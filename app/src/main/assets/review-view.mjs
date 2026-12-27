import {Chess} from './vendor/chess.mjs';
import {scoreCp,uci,winChance} from './core.mjs';
import {UciEngine} from './engine.mjs';
import {compareLines,critical,explain,formatScore,grades,meanAccuracy,moveLabel,moveToken,openingKey,playLine,
    restoreReport,summaries,terminalScore,whiteScore} from './review.mjs';
import {chartPly,paintBar,paintChart,ReviewBoard,scoreSummary} from './review-graphics.mjs';

const $ = id=>document.getElementById(id);
function element(tag,text,className) {
    const node=document.createElement(tag);
    if (text) node.textContent=text;
    if (className) node.className=className;
    return node;
}
function action(text,run,className) {
    const node=element('button',text,className);
    node.type='button';
    node.onclick=run;
    return node;
}
const accuracy = value=>value===null?'—':value.toFixed(1)+'%';
const tokens = moves=>moves.map(uci);
const gradeStyle = key=>critical.has(key)?'bad':key==='inaccuracy'?'warn':'good';
const preferenceIds = ['showArrows','showBar','showGrade','showClock','lineDelay'];
const gradeMarks = {brilliant:'!!',great:'!',best:'✓',excellent:'✓',good:'✓',book:'Т',
    inaccuracy:'?!',mistake:'?',miss:'×',blunder:'??'};

export class ReviewView {
    constructor({available,share,say}) {
        Object.assign(this,{available,share,say,active:false,ply:0,flipped:false,liveCache:new Map()});
        this.board=new ReviewBoard($('board'),$('arrows'),square=>this.choose(square));
        this.bind();
    }

    bind() {
        const handlers={
            first:()=>this.stepTo(0), prev:()=>this.stepTo(this.index-1),
            next:()=>this.stepTo(this.index+1), last:()=>this.stepTo(this.limit),
            previousKey:()=>this.jumpKey(-1), nextKey:()=>this.jumpKey(1),
            flipBoard:()=>{this.flipped=!this.flipped;this.renderPosition();},
            bestLine:()=>this.startBest(),retry:()=>this.retry(),explore:()=>this.startBranch(this.ply,'free'),
            versus:()=>this.startBot(),returnGame:()=>this.select(this.ply),
            playLine:()=>this.togglePlay(),hint:()=>{this.branch.hint=true;this.renderPosition();},
            keepLine:()=>this.saveLine(),liveLines:()=>this.requestLines(),sharePgn:()=>this.share(this.report.pgn),
            threat:()=>this.showThreat(),resetBranch:()=>this.resetBranch()
        };
        for (const [id,handler] of Object.entries(handlers)) $(id).onclick=()=>{if (this.report) handler();};
        $('moveFilter').onchange=()=>{this.renderMoves();this.renderKeyButtons();};
        for (const id of preferenceIds) {
            const input=$(id);
            const saved=localStorage.getItem('review.'+id);
            if (saved!==null) {
                if (input.type==='checkbox') input.checked=saved==='true';
                else input.value=saved;
            }
            input.onchange=()=>{
                localStorage.setItem('review.'+id,input.type==='checkbox'?input.checked:input.value);
                this.renderPosition();
            };
        }
        const canvas=$('chart'), scrub=$('chartCursor');
        scrub.oninput=()=>this.select(+scrub.value);
        const scrubAt = event=>this.select(chartPly(canvas,event.clientX,this.report.rows.length));
        canvas.onpointerdown=event=>{
            if (!event.isPrimary || event.button!==0) return;
            canvas.setPointerCapture(event.pointerId);
            scrubAt(event);
        };
        canvas.onpointermove=event=>{
            if (canvas.hasPointerCapture(event.pointerId)) scrubAt(event);
        };
        $('promotionDialog').onclose=()=>{
            const pending=this.promotion;
            this.promotion=null;
            if (!pending || this.branch!==pending.branch || this.branch.index!==pending.index) return;
            const choice=pending.moves.find(move=>move.promotion===$('promotionDialog').returnValue);
            if (choice) this.play(choice);
        };
    }

    setActive(active) {
        this.active=active;
        if (!active) this.suspend();
        else if (this.report) this.renderPosition();
    }

    suspend() {
        this.stopAutoplay();
        this.stopLive();
        this.promotion=null;
        if ($('promotionDialog').open) $('promotionDialog').close();
    }

    clear() {
        this.suspend();
        this.report=this.branch=null;
        this.liveCache.clear();
        $('results').hidden=true;
    }

    show(report,book) {
        this.clear();
        this.report=restoreReport(Chess,report);
        this.report.savedLines ??= [];
        this.gamePath=this.report.rows.map(moveToken);
        this.book=book;
        this.ply=0;
        this.flipped=false;
        $('results').hidden=false;
        $('reviewPlayers').textContent=this.player('w')+' — '+this.player('b');
        $('chartCursor').max=report.rows.length;
        $('moveFilter').value='all';
        this.renderSummary();
        this.renderMoves();
        this.renderSaved();
        this.select(0);
    }

    get index() {return this.branch?.index ?? this.ply;}
    get limit() {return this.branch?.moves.length ?? this.report.rows.length;}
    get row() {return this.report.rows[this.ply-1];}
    get reviewTarget() {return this.row || this.report.rows[0];}
    fenAt(ply) {return this.report.rows[ply-1]?.after || this.report.start;}
    player(color) {return color==='w'?this.report.headers.White||'Белые':this.report.headers.Black||'Чёрные';}

    livePosition() {
        const main=this.gamePath.slice(0,this.branch?.anchor ?? this.ply);
        const moves=this.branch?.moves.slice(0,this.branch.index) || [];
        const board=new Chess(this.report.start);
        const paths=[...main,...tokens(moves)];
        for (const move of paths) board.move(move);
        return {board,paths,key:paths.join(' ')};
    }

    select(ply) {
        if (!this.report || (!this.branch && ply===this.ply && this.chess)) return;
        this.suspend();
        this.branch=null;
        this.selectedSquare=null;
        this.ply=Math.max(0,Math.min(this.report.rows.length,ply));
        this.chess=null;
        this.renderPosition();
    }

    stepTo(index) {
        if (!this.branch) return this.select(index);
        this.stopAutoplay();
        this.stopLive();
        this.branch.index=Math.max(0,Math.min(this.limit,index));
        this.branch.message='';
        this.selectedSquare=null;
        this.renderPosition();
    }

    startBranch(anchor,kind,moves=[],index=0) {
        this.suspend();
        this.branch={anchor,kind,moves,index,hint:false,message:''};
        this.selectedSquare=null;
        this.renderPosition();
    }

    startBest() {
        const target=this.reviewTarget;
        const line=playLine(Chess,target.before,target.lines[0]?.pv || []);
        if (line.length) this.startBranch(Math.max(0,this.ply-1),'engine',line);
    }

    retry() {
        if (this.row && critical.has(this.row.key)) this.startBranch(this.ply-1,'retry');
    }

    startBot() {
        const {board}=this.livePosition();
        if (terminalScore(board)) return this.say('В этой позиции партия уже завершена.');
        const moves=this.branch?.moves.slice(0,this.branch.index) || [];
        this.startBranch(this.branch?.anchor ?? this.ply,'bot',moves,moves.length);
        this.branch.human=board.turn();
        this.renderPosition();
    }

    resetBranch() {
        this.startBranch(this.branch.anchor,'free');
    }

    async showThreat() {
        const branch=this.branch;
        const {board,key}=this.livePosition();
        if (board.isCheck() || terminalScore(board)) return;
        if (branch.threat?.key===key) {
            branch.threat=null;
            branch.message='';
            this.renderPosition();
            return;
        }
        board.move('--');
        if (terminalScore(board)) return;
        const result=await this.search({},'Проверяю угрозу соперника…',board.fen());
        if (!result || this.branch!==branch) return;
        const [move]=playLine(Chess,board.fen(),[result[0].best]);
        if (move) {
            branch.threat={key,token:uci(move)};
            branch.message='Если пропустить ход, Stockfish предлагает сопернику '+move.san+'.';
        }
        this.renderPosition();
    }

    choose(square) {
        if (!this.branch || !this.active || !this.available() || terminalScore(this.chess)) return;
        if (this.branch.kind==='bot' && this.chess.turn()!==this.branch.human) return;
        if (this.selectedSquare===square) {
            this.selectedSquare=null;
            return this.renderPosition();
        }
        const choices=this.legal.filter(m=>m.from===this.selectedSquare && m.to===square);
        if (!choices.length) {
            this.selectedSquare=this.chess.get(square)?.color===this.chess.turn()?square:null;
            return this.renderPosition();
        }
        if (choices.length===1) return this.play(choices[0]);
        this.promotion={branch:this.branch,index:this.index,moves:choices};
        $('promotionDialog').returnValue='';
        $('promotionDialog').showModal();
    }

    async play(move) {
        const branch=this.branch;
        if (!branch || !this.available()) return;
        if (branch.kind==='retry' && !branch.index) return this.checkRetry(branch,move);
        this.stopAutoplay();
        this.stopLive();
        branch.message='';
        this.append(move);
        if (branch.kind==='bot' && !terminalScore(this.chess)) this.requestLines(true);
    }

    append(move) {
        const branch=this.branch;
        const ahead=branch.moves[branch.index];
        if (!ahead || uci(ahead)!==uci(move)) {
            branch.moves=branch.moves.slice(0,branch.index);
            branch.moves.push(move);
        }
        branch.index++;
        this.selectedSquare=null;
        this.renderPosition();
    }

    async checkRetry(branch,move) {
        const row=this.report.rows[branch.anchor], token=uci(move);
        const accepted=score=>winChance(scoreCp(row.bestEval))-winChance(scoreCp(score))<.015
            && !(row.bestEval.kind==='mate' && row.bestEval.value>0
                && (score.kind!=='mate' || score.value<=0));
        const known=row.lines.find(line=>line.best===token) || (moveToken(row)===token?row.actualEval:null);
        let score=known;
        if (!known) {
            const result=await this.search({only:token},'Проверяю ход '+move.san+'…');
            if (!result || this.branch!==branch) return;
            [score]=result;
        } else this.stopLive();
        this.selectedSquare=null;
        if (token===row.bestEval.best || accepted(score)) {
            branch.moves=playLine(Chess,row.before,score.pv?.length?score.pv:[token]);
            branch.index=1;
            branch.kind='solved';
            branch.message='Получилось. Можно разыграть продолжение.';
        } else {
            branch.message=move.san+' ухудшает позицию. Попробуй ещё раз или открой подсказку.';
        }
        this.renderPosition();
    }

    togglePlay() {
        if (this.autoplay) {
            this.stopAutoplay();
            return this.renderPosition();
        }
        const tick=()=>{
            this.autoplay=null;
            if (!this.branch || !this.active || !this.available()) return;
            if (this.index<this.limit) this.branch.index++;
            this.selectedSquare=null;
            if (this.index<this.limit) this.autoplay=setTimeout(tick,+$('lineDelay').value || 800);
            this.renderPosition();
        };
        tick();
    }

    stopAutoplay() {clearTimeout(this.autoplay);this.autoplay=null;}

    stopLive() {
        const job=this.job;
        this.job=null;
        job?.engine.close();
        if (job?.branch) job.branch.message='';
    }

    async search(options,message,otherFen=null) {
        if (!this.active || !this.available()) return null;
        this.stopLive();
        const branch=this.branch, {board,paths}=this.livePosition();
        if (terminalScore(board)) return null;
        let engine;
        try {engine=new UciEngine();}
        catch(error) {
            branch.message='Stockfish: '+error.message;
            this.renderPosition();
            return null;
        }
        const job={engine,branch};
        this.job=job;
        branch.message=message;
        this.renderPosition();
        try {
            await engine.init();
            const result=await engine.evaluate(otherFen || this.report.start,Math.min(this.report.depth,16),
                {...options,paths:otherFen?[]:paths});
            if (this.job!==job || !this.active || !this.available()) return null;
            branch.message='';
            return result;
        } catch (error) {
            if (this.job===job) branch.message='Stockfish: '+error.message;
            return null;
        } finally {
            engine.close();
            if (this.job===job) {
                this.job=null;
                this.renderPosition();
            }
        }
    }

    async requestLines(bot=false) {
        if (!this.branch || this.job || !this.available()) return;
        if (this.branch.kind==='bot' && this.chess.turn()!==this.branch.human) bot=true;
        const branch=this.branch, {board,key}=this.livePosition();
        if (terminalScore(board)) return;
        let result=this.liveCache.get(key);
        if (!result) {
            result=await this.search({count:3},bot?'Stockfish отвечает…':'Stockfish считает варианты…');
            if (!result || this.branch!==branch) return;
            if (this.liveCache.size>=64) this.liveCache.delete(this.liveCache.keys().next().value);
            this.liveCache.set(key,result);
        }
        if (bot) {
            const [move]=playLine(Chess,board.fen(),[result[0].best]);
            if (move) this.append(move);
        } else this.renderPosition();
    }

    keyPlies() {
        const filter=$('moveFilter').value;
        return this.report.rows.flatMap((row,i)=>{
            const moment=critical.has(row.key) || row.key==='great' || row.key==='brilliant';
            return moment && (filter!=='w' && filter!=='b' || filter===row.color) ? [i+1] : [];
        });
    }

    jumpKey(direction) {
        const list=this.keyPlies();
        const target=direction>0?list.find(i=>i>this.ply):list.reverse().find(i=>i<this.ply);
        if (target!==undefined) this.select(target);
    }

    renderKeyButtons() {
        const list=this.keyPlies();
        $('previousKey').disabled=!list.some(i=>i<this.ply);
        $('nextKey').disabled=!list.some(i=>i>this.ply);
    }

    saveLine() {
        const branch=this.branch;
        const path=tokens(branch.moves.slice(0,branch.index));
        if (!path.length) return;
        const title=branch.moves.slice(0,3).map(move=>move.san).join(' ');
        const lines=this.report.savedLines;
        if (!lines.some(line=>line.anchor===branch.anchor && line.path.join(' ')===path.join(' '))) {
            lines.push({anchor:branch.anchor,path,title});
        }
        this.renderSaved();
        $('save').click();
    }

    renderSaved() {
        const list=$('savedLines');
        list.replaceChildren();
        if (!this.report.savedLines.length) list.append(element('p','Сохрани вариант после первого хода.','muted'));
        for (const line of this.report.savedLines) {
            const row=element('div',null,'saved-line');
            row.append(action(line.title,()=>{
                this.select(line.anchor);
                this.startBranch(line.anchor,'free',playLine(Chess,this.fenAt(line.anchor),line.path));
            }),action('Удалить',()=>{
                this.report.savedLines=this.report.savedLines.filter(saved=>saved!==line);
                this.renderSaved();
                $('save').click();
            }));
            list.append(row);
        }
    }

    renderOpening(fen) {
        const choices=this.book?.[openingKey(fen)]?.[1] || [];
        const out=$('openingChoices');
        out.replaceChildren();
        const from=this.chess.fen();
        for (const token of choices) {
            const [move]=playLine(Chess,from,[token]);
            if (!move) continue;
            out.append(action(move.san,()=>{
                if (!this.available()) return;
                const prefix=this.branch?.moves.slice(0,this.index) || [];
                const anchor=this.branch?.anchor ?? this.ply;
                this.startBranch(anchor,'free',[...prefix,move],prefix.length+1);
            }));
        }
        if (!out.childElementCount) out.append(element('p','Для этой позиции в базе нет продолжений.','muted'));
    }

    renderMoves() {
        const list=$('moves'), filter=$('moveFilter').value, key=this.keyPlies();
        const visible=new Set(key);
        list.replaceChildren();
        for (const [i,row] of this.report.rows.entries()) {
            if (filter!=='all' && !visible.has(i+1)) continue;
            const item=action('',()=>this.select(i+1),'move');
            item.dataset.ply=i+1;
            item.append(element('span',moveLabel(row)),element('span',row.label,gradeStyle(row.key)));
            list.append(item);
        }
        if (!list.childElementCount) list.append(element('p','Для выбранного фильтра моментов нет.','muted'));
        this.markMove();
    }

    markMove() {
        const list=$('moves'), old=list.querySelector('[aria-current=true]');
        if (old) {old.classList.remove('current');old.removeAttribute('aria-current');}
        const selected=list.querySelector(`[data-ply="${this.ply}"]`);
        if (selected) {selected.classList.add('current');selected.setAttribute('aria-current','true');}
    }

    renderSummary() {
        const rows=this.report.rows, stats=$('stats');
        stats.replaceChildren();
        for (const color of ['w','b']) {
            const stat=element('div',this.player(color),'stat');
            stat.append(element('strong',accuracy(meanAccuracy(rows,color))));
            stats.append(stat);
        }
        const swing=rows.reduce((best,row,i)=>row.loss>best.loss?{i,loss:row.loss}:best,{i:0,loss:0});
        $('gameSummary').replaceChildren(
            document.createTextNode('Точность ChessLens · глубина '+this.report.depth+'. '),
            swing.loss>0?action('Крупнейшая потеря · '+moveLabel(rows[swing.i]),()=>this.select(swing.i+1),'text-button')
                :document.createTextNode('Заметных потерь оценки движок не нашёл.')
        );
        $('openingName').textContent=this.report.opening || 'Дебют не определён';
        const phases=$('phaseStats'), counts=$('gradeCounts');
        phases.replaceChildren(element('h3','Стадии'));
        for (const phase of summaries(rows)) {
            const line=action('',()=>this.select(phase.first),'summary-row');
            line.append(element('span',phase.label),element('span',accuracy(phase.white)),element('span',accuracy(phase.black)));
            phases.append(line);
        }
        counts.replaceChildren(element('h3','Оценки ходов'));
        const header=element('div',null,'summary-row muted');
        header.append(element('span','Категория'),element('span','Белые'),element('span','Чёрные'));
        counts.append(header);
        for (const [key,label] of Object.entries(grades)) {
            const entry=element('div',null,'summary-row');
            entry.append(element('span',label,gradeStyle(key)),...['w','b'].map(c=>
                element('span',String(rows.filter(row=>row.key===key && row.color===c).length))));
            counts.append(entry);
        }
    }

    renderDetail() {
        const row=this.row, target=this.reviewTarget, out=$('detail');
        const next=this.report.rows[this.ply];
        const [suggestion]=next ? playLine(Chess,next.before,next.lines[0]?.pv.slice(0,1) || []) : [];
        out.replaceChildren(element('h3',row?moveLabel(row)+' · '+row.label:'Начальная позиция',gradeStyle(row?.key)));
        if (row) {
            out.append(element('p',explain(Chess,row)));
            for (const note of compareLines(Chess,row)) out.append(element('p',note,'coach-line'));
            const before=whiteScore(row.bestEval,row.color), actual=whiteScore(row.actualEval,row.color);
            out.append(element('p',`По оценке Stockfish ${formatScore(before)} → ${formatScore(actual)} для белых. Потеря ${row.loss.toFixed(1)} п. п.`,'muted'));
            if ($('showClock').checked && row.time!=null) {
                out.append(element('p','Время хода · '+row.time.toLocaleString('ru-RU',{maximumFractionDigits:1})+' с','muted'));
            }
        }
        if (suggestion) out.append(element('p','Подсказка в позиции · '+suggestion.san,'muted'));
        $('bestLine').disabled=!target.lines[0]?.pv.length;
        $('retry').disabled=!row || !critical.has(row.key);
    }

    renderLines(fen,engineLines,paths) {
        const out=$('engineLines');
        out.replaceChildren();
        out.hidden=!engineLines.length;
        if (out.hidden) return;
        out.append(element('h3','Варианты Stockfish'));
        const side=new Chess(fen).turn();
        for (const line of engineLines) {
            const moves=playLine(Chess,fen,line.pv);
            if (!moves.length) continue;
            const item=action('',()=>{
                if (!this.available()) return;
                const prefix=this.branch?.moves.slice(0,this.index)||[];
                this.startBranch(this.branch?.anchor ?? this.ply,'engine',[...prefix,...moves],prefix.length);
            },'engine-line');
            item.append(element('strong',formatScore(whiteScore(line,side))),element('span',moves.map(m=>m.san).join(' ')));
            out.append(item);
        }
        if (paths && this.branch?.kind==='engine' && this.branch.index<this.branch.moves.length)
            out.prepend(element('p','Продолжение на доске '+this.branch.moves.slice(this.branch.index).map(m=>m.san).join(' '),'muted'));
    }

    renderPosition() {
        if (!this.report) return;
        const branch=this.branch;
        const {board,key}=branch ? this.livePosition()
            : {board:new Chess(this.fenAt(this.ply)),key:this.gamePath.slice(0,this.ply).join(' ')};
        this.chess=board;
        const fen=board.fen(), after=this.report.rows[this.ply], branchMove=branch?.moves[branch.index-1];
        const move=branch ? branchMove || this.report.rows[branch.anchor-1] : this.row;
        const legal=branch ? board.moves({verbose:true}) : [];
        this.legal=legal;
        const targets=new Set(legal.filter(m=>m.from===this.selectedSquare).map(m=>m.to));
        const originalPlies=branch ? branch.anchor : this.ply;
        const reportScore=this.report.positions[this.ply];
        const terminal=terminalScore(board) || (!branch && this.ply===this.limit
            && reportScore?.kind==='cp' && reportScore.value===0 && this.report.repetition ? reportScore:null);
        const live=this.liveCache.get(key) || [];
        const score=terminal ? whiteScore(terminal,board.turn()) : live.length ? whiteScore(live[0],board.turn())
            : !branch || !branch.index ? this.report.positions[originalPlies] : null;
        const hiddenRetry=branch?.kind==='retry' && !branch.hint;
        const suggested=branch ? (hiddenRetry ? null : branch.kind==='retry' ? this.report.rows[branch.anchor].bestEval.best
            : branch.moves[branch.index] ? uci(branch.moves[branch.index]) : live[0]?.best) : after?.bestEval.best;
        const threat=branch?.threat?.key===key ? branch.threat.token : null;
        this.board.render(board,{flipped:this.flipped,move,token:$('showArrows').checked?suggested:null,threat,
            from:this.selectedSquare,targets,
            enabled:!!branch && !terminal && this.active && this.available() && (branch.kind!=='bot' || board.turn()===branch.human),
            grade:!branch && $('showGrade').checked ? gradeMarks[this.row?.key] : null});
        $('evalBar').hidden=!$('showBar').checked;
        paintBar($('evalBar'),hiddenRetry?null:score,this.flipped);
        const stateTitle=branch ? {retry:'Исправление хода',engine:'Вариант Stockfish',free:'Свободный анализ',
            solved:'Исправленный вариант',bot:'Партия со Stockfish'}[branch.kind] : 'Позиция в партии';
        $('boardHeading').textContent=stateTitle+' · '+(terminal?.kind==='mate'?'мат':terminal?'ничья':board.turn()==='w'?'ход белых':'ход чёрных');
        $('graphScore').textContent=scoreSummary(this.report.positions[this.ply]);
        $('chartCursor').value=this.ply;
        $('chartCursor').setAttribute('aria-valuetext',(this.row?moveLabel(this.row):'Начало')+' · '+$('graphScore').textContent);
        paintChart($('chart'),this.report,this.ply);
        $('currentMove').textContent=branch ? (branchMove?moveLabel(branchMove):'Начало варианта')+` · ${this.index}/${this.limit}`
            : this.row ? moveLabel(this.row)+` · ${this.ply}/${this.limit}` : `Начало · 0/${this.limit}`;
        $('first').disabled=$('prev').disabled=this.index===0;
        $('last').disabled=$('next').disabled=this.index===this.limit;
        $('first').setAttribute('aria-label',branch?'Начало варианта':'Начало партии');
        $('last').setAttribute('aria-label',branch?'Конец варианта':'Конец партии');
        $('branchTools').hidden=!branch;
        $('hint').hidden=branch?.kind!=='retry';
        $('playLine').hidden=!branch?.moves.length || branch.kind==='bot';
        $('playLine').disabled=!this.autoplay && this.index===this.limit;
        $('playLine').textContent=this.autoplay?'Пауза':'Автоходы';
        $('playLine').setAttribute('aria-pressed',String(!!this.autoplay));
        $('keepLine').disabled=!branch?.index;
        $('liveLines').hidden=branch?.kind==='retry';
        $('liveLines').disabled=!!this.job || !!terminal;
        $('threat').hidden=branch?.kind==='retry' || branch?.kind==='bot';
        $('threat').disabled=!!this.job || !!terminal || board.isCheck();
        $('threat').setAttribute('aria-pressed',String(!!threat));
        $('resetBranch').hidden=branch?.kind==='retry' || branch?.kind==='bot';
        $('resetBranch').disabled=!this.limit;
        $('branchFeedback').hidden=!branch;
        $('branchFeedback').textContent=branch?.message || (branch?.kind==='retry' && branch.hint
            ? 'Подсказка · '+(playLine(Chess,fen,[suggested])[0]?.san || '')
            : branch?.kind==='retry' ? 'Найди более сильный ход. Нажми на фигуру, затем на клетку.' : branch ? scoreSummary(score) : '');
        $('flipBoard').setAttribute('aria-pressed',String(this.flipped));
        this.renderKeyButtons();
        this.markMove();
        $('detail').hidden=hiddenRetry;
        this.renderDetail();
        this.renderLines(fen,branch ? (branch.kind==='retry'?[]:live) : after?.lines || [],branch);
        this.renderOpening(fen);
    }
}
