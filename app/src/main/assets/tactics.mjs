import {UciEngine} from './engine.mjs';

// Compare both moves from the same side, depth and search, in centipawns.
export async function checkLine(engine,a,token,feedback={}) {
    const fen=a.chess.fen(), remaining=a.limit-a.index;
    const scores=await engine.evaluate(fen,14,{only:a.expected+' '+token,count:2});
    const actual=scores.find(s=>s.pv[0]===token);
    const ref=scores.find(s=>s.pv[0]===a.expected);
    if (!actual||!ref) throw Error('Incomplete comparison');
    if (actual.pv[1]) {
        const board=new Chess(fen);
        const first=board.move(moveToken(token));
        const reply=board.move(moveToken(actual.pv[1]));
        const consequence=board.isCheckmate()?' и ставит мат':reply.captured?' и забирает '+({p:'пешку',b:'слона',n:'коня',q:'ферзя',r:'ладью'})[reply.captured]:board.inCheck()?' с шахом':'';
        feedback.message='После '+first.san+' соперник может ответить '+reply.san+consequence+'. ';
    }
    const forced=a.puzzle.tags.includes('mate');
    const wins=actual.kind==='mate'&&actual.value>0;
    if (forced) {
        if (!wins||actual.value*2-1>remaining) return null;
    } else if (!wins) {
        if (ref.kind!=='cp'||actual.kind!=='cp'||actual.value<ref.value-25||
            (ref.value>0&&actual.value<=0)) return null;
    }
    const board=new Chess(fen), tail=[];
    const size=wins?Math.min(remaining,actual.value*2-1):remaining;
    while (tail.length<size) {
        const pv=tail.length?(await engine.evaluate(board.fen(),14))[0].pv:actual.pv;
        if (!pv.length) throw Error('Missing continuation');
        for (const move of pv) {
            board.move(moveToken(move));
            tail.push(move);
            if (board.isCheckmate()&&tail.length%2) return tail;
            if (board.isGameOver()) return null;
            if (tail.length===size) break;
        }
    }
    if (forced) throw Error('Incomplete mate');
    return tail;
}
import {Chess} from './vendor/chess.mjs';
import {uci} from './core.mjs';
import {PracticeBoard} from './practice-board.mjs';
import {boardMoveMs} from './review-graphics.mjs';
import {PUZZLE_ROWS} from './tactics-data.mjs';

export const PUZZLES=PUZZLE_ROWS.map(([id,fen,line,rating,tags,source])=>({
    id,fen,line:line.split(' '),rating,tags:tags.split(' '),source
}));
const DAILY_POOL=PUZZLES.filter(puzzle=>puzzle.rating>=1150&&puzzle.rating<=2000);
const STORE_KEY='chesslens.tactics.v1';
const START_RATING=1250;
const RUSH_LIMITS={'3':180000,'5':300000,survival:null};
const rushLabels={'3':'3 минуты','5':'5 минут',survival:'Без таймера'};
const modeLabels={daily:'Задача дня',train:'Тренировка',rush:'Спринт'};
const themes={all:'Все темы',mate:'Матовые комбинации',mateIn1:'Мат в один ход',
    mateIn2:'Мат в два хода',fork:'Вилка',pin:'Связка',skewer:'Линейный удар',
    discoveredAttack:'Вскрытое нападение',sacrifice:'Жертва',hangingPiece:'Незащищённая фигура',
    endgame:'Эндшпиль',promotion:'Превращение пешки',defensiveMove:'Защитный ход'};
const difficulties={adaptive:'По рейтингу',easy:'Лёгкая',medium:'Средняя',hard:'Сложная'};
const ranges={adaptive:[0,Infinity],easy:[0,1199],medium:[1200,1699],hard:[1700,Infinity]};
const towards={easy:1000,medium:1450,hard:1990};
const formatSide=color=>color==='w'?'Ход белых':'Ход чёрных';
const goals=[
    ['defensiveMove','Защита','Отрази угрозу соперника и сохрани позицию.'],
    ['promotion','Превращение','Проведи пешку до последней горизонтали и выбери фигуру.'],
    ['fork','Вилка','Напади одной фигурой сразу на две цели и используй двойную угрозу.'],
    ['pin','Связка','Используй то, что уход одной фигуры открывает удар по другой.'],
    ['skewer','Линейный удар','Заставь переднюю фигуру отойти, чтобы взять фигуру за ней.'],
    ['discoveredAttack','Вскрытое нападение','Освободи линию для атаки другой своей фигурой.'],
    ['hangingPiece','Слабая защита','Найди фигуру соперника, которую можно выгодно забрать.'],
    ['trappedPiece','Ловля фигуры','Лиши фигуру соперника безопасных полей для отхода.'],
    ['sacrifice','Жертва','Найди, как отдать материал ради более сильной угрозы.'],
    ['equality','Равновесие','Найди продолжение, которое уравнивает шансы.'],
    ['endgame','Эндшпиль','Добейся преимущества в окончании. Проверь взятия и проходные пешки.']
];

export function puzzleTask(a,theme='all') {
    if (!a || a.finished) return '';
    const tags=a.puzzle.tags, total=a.puzzle.line.length/2, step=a.index/2+1;
    const matches=goals.filter(([tag])=>tags.includes(tag));
    let [,title,goal]=matches.find(([tag])=>tag===theme) || matches[0] ||
        ['', 'Тактика','Найди сильнейшее продолжение. Проверь шахи, взятия и угрозы.'];
    if (tags.includes('mate')) {
        title='Матовая комбинация';
        const left=total-step+1;
        goal=left===1?'Поставь мат за один ход.': 'Поставь мат за '+left+(left<5?' хода.':' ходов.');
    } else if (step>1) {
        goal=step===total?'Заверши комбинацию сильнейшим ходом.':'Соперник ответил. Найди продолжение комбинации.';
    }
    return title+' · '+formatSide(a.color)+' · '+step+' из '+total+'\n'+goal;
}

const moveToken=token=>({from:token.slice(0,2),to:token.slice(2,4),promotion:token[4]});
const has=(record,key)=>Object.prototype.hasOwnProperty.call(record,key);

export function dayKey(date=new Date()) {
    const year=date.getFullYear(), month=date.getMonth()+1, day=date.getDate();
    return [year,month,day].map((part,i)=>String(part).padStart(i===0?4:2,'0')).join('-');
}

export function dailyPuzzle(key) {
    const day=Math.floor(Date.parse(key+'T00:00:00Z')/86400000);
    if (!Number.isFinite(day)) return DAILY_POOL[0];
    const index=((day%DAILY_POOL.length)+DAILY_POOL.length)%DAILY_POOL.length;
    return DAILY_POOL[index];
}

export function eligiblePuzzles(theme,difficulty) {
    const [min,max]=ranges[difficulty]??ranges.adaptive;
    return PUZZLES.filter(puzzle=>(theme==='all'||puzzle.tags.includes(theme))
        && puzzle.rating>=min && puzzle.rating<=max);
}

export function pickPuzzle(pool,target,seen,random=Math.random) {
    const nearest=pool.filter(puzzle=>!seen.has(puzzle.id))
        .sort((a,b)=>Math.abs(a.rating-target)-Math.abs(b.rating-target)).slice(0,10);
    return nearest[Math.floor(random()*nearest.length)]??null;
}

export function ratingFor(rating,difficulty,success) {
    const expectation=1/(1+10**((difficulty-rating)/400));
    const change=success?Math.max(1,Math.round(28*(1-expectation))):-Math.max(1,Math.round(28*expectation));
    return Math.max(400,Math.min(3000,rating+change));
}

export function positionAt(puzzle,step=0) {
    const chess=new Chess(puzzle.fen);
    const moves=puzzle.line.slice(0,step+1).map(token=>chess.move(moveToken(token)));
    return {chess,move:moves.at(-1),moves};
}

export class PuzzleAttempt {
    constructor(puzzle,saved={}) {
        if (Array.isArray(saved.branch)&&saved.branch.length>=2&&saved.branch.length%2===0
            &&saved.branch.length<=puzzle.line.length&&saved.branch[0]===puzzle.line[0]) {
            try {
                positionAt({...puzzle,line:saved.branch},saved.branch.length-1);
                puzzle={...puzzle,line:saved.branch,custom:true};
            } catch { saved={}; }
        }
        this.puzzle=puzzle;
        this.limit=puzzle.line.length-1;
        const index=Number.isInteger(saved.index)?saved.index:0;
        this.index=Math.max(0,Math.min(this.limit,index%2===0||index===this.limit?index:0));
        this.finished=this.index===this.limit?'solved':saved.finished==='revealed'?'revealed':null;
        this.wrong=Boolean(saved.wrong);
        this.assisted=Boolean(saved.assisted);
        this.tried=Boolean(saved.tried);
        this.scored=Boolean(saved.scored);
        this.credited=Boolean(saved.credited);
        const alternativeStep=saved.alternativeStep;
        const hasAlternative=saved.alternative&&this.finished==='solved'&&Number.isInteger(alternativeStep)
            &&alternativeStep>=0&&alternativeStep<this.limit&&alternativeStep%2===0;
        const step=hasAlternative?alternativeStep:this.index;
        const position=positionAt(puzzle,step);
        this.chess=position.chess;
        this.last=position.move;
        this.color=position.moves[0].color==='w'?'b':'w';
        this.alternative=null;
        if (hasAlternative) {
            try {
                const move=this.chess.move(moveToken(saved.alternative));
                if (!this.chess.isCheckmate()) throw Error('Expected checkmate');
                this.alternative=saved.alternative;
                this.alternativeStep=step;
                this.last=move;
            } catch {
                const canonical=positionAt(puzzle,this.limit);
                this.chess=canonical.chess;
                this.last=canonical.move;
            }
        }
        this.hintToken=null;
        this.wrongToken=null;
    }

    useLine(tail) {
        const line=this.puzzle.line.slice(0,this.index+1).concat(tail);
        this.puzzle={...this.puzzle,line,custom:true};
        this.limit=line.length-1;
    }

    get expected() { return this.puzzle.line[this.index+1]; }

    play(candidate) {
        if (this.finished) return 'ignored';
        let move;
        try { move=this.chess.move(candidate); }
        catch { return 'ignored'; }
        const token=uci(move);
        const mate=this.chess.isCheckmate();
        if (token!==this.expected && !mate) {
            this.chess.undo();
            this.hintToken=null;
            this.wrong=true;
            this.wrongToken=token;
            return 'wrong';
        }

        this.hintToken=null;
        this.wrongToken=null;
        this.last=move;
        if (mate && token!==this.expected) {
            this.alternative=token;
            this.alternativeStep=this.index;
            this.index=this.limit;
        } else {
            this.index++;
        }
        if (this.index===this.limit || mate) {
            this.finished='solved';
            return 'solved';
        }
        this.last=this.chess.move(moveToken(this.expected));
        this.index++;
        return 'right';
    }

    hint() {
        if (this.finished) return;
        this.assisted=true;
        this.wrongToken=null;
        this.hintToken=this.expected;
    }

    reveal() {
        if (!this.finished) {
            this.assisted=true;
            this.finished='revealed';
        }
    }

    snapshot() {
        const {index,finished,wrong,assisted,tried,scored,credited,alternative,alternativeStep}=this;
        return {branch:this.puzzle.custom?this.puzzle.line:undefined,id:this.puzzle.id,index,finished,wrong,assisted,tried,scored,credited,alternative,alternativeStep};
    }
}

export class RushRound {
    constructor(kind,pool=PUZZLES,random=Math.random) {
        this.kind=kind;
        this.pool=pool;
        this.random=random;
        this.remaining=RUSH_LIMITS[kind];
        this.since=null;
        this.solved=0;
        this.failed=[];
        this.seen=new Set();
        this.reason=null;
        this.next();
    }

    tick(now,running) {
        if (this.reason) return;
        if (this.remaining!==null && this.since!==null) {
            this.remaining=Math.max(0,this.remaining-Math.max(0,now-this.since));
            if (this.remaining===0) return this.end('time');
        }
        this.since=running?now:null;
    }

    get active() { return !this.reason && this.since!==null; }

    play(move) {
        if (!this.active) return 'ignored';
        const result=this.attempt.play(move);
        if (result==='wrong') {
            this.failed.push(this.attempt.puzzle);
            if (this.failed.length===3) this.end('mistakes');
            else this.next();
        }
        if (result==='solved') {
            this.solved++;
            this.next();
        }
        return result;
    }

    next() {
        const target=Math.min(2480,770+this.solved*65);
        const puzzle=pickPuzzle(this.pool,target,this.seen,this.random);
        if (!puzzle) return this.end('deck');
        this.seen.add(puzzle.id);
        this.attempt=new PuzzleAttempt(puzzle);
    }

    end(reason='manual') {
        this.reason??=reason;
        this.since=null;
    }
}

function blankProgress() {
    return {rating:START_RATING,attempted:0,solved:0,clean:0,
        best:{'3':0,'5':0,survival:0},daily:{},recent:[],theme:'all',difficulty:'adaptive',rush:'3'};
}

function readProgress() {
    const defaults=blankProgress();
    try {
        const saved=JSON.parse(localStorage.getItem(STORE_KEY));
        if (!saved||typeof saved!=='object') return defaults;
        for (const key of ['rating','attempted','solved','clean']) {
            if (Number.isInteger(saved[key])&&saved[key]>=0) defaults[key]=saved[key];
        }
        if (has(themes,saved.theme)) defaults.theme=saved.theme;
        if (has(difficulties,saved.difficulty)) defaults.difficulty=saved.difficulty;
        if (has(rushLabels,saved.rush)) defaults.rush=saved.rush;
        if (saved.daily&&typeof saved.daily==='object'&&!Array.isArray(saved.daily)) defaults.daily=saved.daily;
        if (Array.isArray(saved.recent)) defaults.recent=saved.recent.filter(id=>typeof id==='string').slice(0,40);
        for (const key of Object.keys(defaults.best)) {
            if (Number.isInteger(saved.best?.[key])&&saved.best[key]>=0) defaults.best[key]=saved.best[key];
        }
    } catch { /* Start with fresh progress if local storage is unavailable. */ }
    return defaults;
}

function element(tag,text='',className='') {
    const el=document.createElement(tag);
    el.textContent=text;
    if (className) el.className=className;
    return el;
}

function action(text,run,className='') {
    const btn=element('button',text,className);
    btn.type='button';
    btn.addEventListener('click',run);
    return btn;
}

function field(title,options,value,change) {
    const label=element('label',title);
    const input=element('select');
    for (const [key,name] of Object.entries(options)) {
        const option=element('option',name);
        option.value=key;
        input.append(option);
    }
    input.value=value;
    input.addEventListener('change',()=>change(input.value));
    label.append(input);
    return {label,input};
}

function clockText(ms) {
    const sec=Math.ceil(ms/1000);
    return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
}

const rushHint='Три разные задачи с ошибкой завершают спринт. Сложность растёт после верных ответов.';
const endReasons={time:'Время вышло.',mistakes:'Три ошибки в разных задачах.',deck:'Все задачи серии сыграны.',manual:'Серия завершена.'};

export class Tactics {
    constructor({host,available,say}) {
        Object.assign(this,{host,available,say,mode:'daily',active:false,viewVisible:!document.hidden,
            progress:readProgress(),trainingSeen:new Set(),messages:{daily:'',train:'',rush:''}});
        this.build();
        this.visibilityChanged=()=>{
            this.viewVisible=!document.hidden;
            this.refreshActivity();
        };
        document.addEventListener('visibilitychange',this.visibilityChanged);
        window.addEventListener('pagehide',()=>{
            this.viewVisible=false;
            this.refreshActivity();
        });
        window.addEventListener('pageshow',this.visibilityChanged);
    }

    build() {
        const modes=element('div','','practice-actions');
        this.modes=modes;
        modes.setAttribute('role','group');
        modes.setAttribute('aria-label','Режим задач');
        this.modeButtons=new Map();
        for (const [mode,label] of Object.entries(modeLabels)) {
            const button=action(label,()=>this.selectMode(mode));
            this.modeButtons.set(mode,button);
            modes.append(button);
        }

        this.rushSetup=element('article');
        const rushSelector=field('Формат спринта',rushLabels,this.progress.rush,value=>{
            this.progress.rush=value;
            this.save();
            this.renderRushSetup();
        });
        this.rushFormat=rushSelector.input;
        this.rushSummary=element('p',rushHint,'muted');
        this.rushTitle=element('h2','Спринт');
        this.startButton=action('Начать спринт',()=>this.startRush(),'primary');
        this.rushReview=element('div','','practice-actions');
        this.rushSetup.append(this.rushTitle,this.rushSummary,rushSelector.label,this.startButton,this.rushReview);

        this.stage=element('div','','practice-split');
        this.stage.hidden=true;
        this.boardPanel=element('div','','practice-board-panel');
        this.task=element('div','','task-card');
        this.task.setAttribute('aria-live','polite');
        this.goal=element('strong');
        this.help=element('small');
        this.task.append(this.goal,this.help);
        this.boardPanel.append(this.task);
        this.board=new PracticeBoard(this.boardPanel,{onMove:move=>this.play(move)});
        const panel=element('article','','practice-panel');
        this.heading=element('h2');
        this.detail=element('p','','muted');
        this.status=element('p','','practice-status');
        this.status.setAttribute('role','status');
        this.status.setAttribute('aria-atomic','true');
        this.rushClock=element('p','','practice-status');
        this.rushClock.setAttribute('role','timer');
        this.filters=element('div');
        this.themeField=field('Тема',themes,this.progress.theme,value=>this.setFilter('theme',value));
        this.difficultyField=field('Сложность',difficulties,this.progress.difficulty,value=>this.setFilter('difficulty',value));
        this.filters.append(this.themeField.label,this.difficultyField.label);

        this.controls=element('div','','practice-actions');
        this.hintButton=action('Подсказка',()=>this.hint());
        this.solutionButton=action('Показать решение',()=>this.showSolution());
        this.nextButton=action('Другая задача',()=>this.nextTraining());
        this.endButton=action('Завершить спринт',()=>this.endRush());
        this.controls.append(this.hintButton,this.solutionButton,this.nextButton,this.endButton);

        this.replayControls=element('div','','practice-actions');
        this.prevReplay=action('Назад',()=>this.stepReplay(-1));
        this.nextReplay=action('Вперёд',()=>this.stepReplay(1));
        this.closeReplayButton=action('Закрыть разбор',()=>this.closeReplay());
        this.replayControls.append(this.prevReplay,this.nextReplay,this.closeReplayButton);
        this.line=element('p','','muted');
        this.boardPanel.prepend(this.rushClock);
        panel.append(this.heading,this.detail,this.status,this.controls,this.replayControls,this.line,this.filters);
        this.stage.append(this.boardPanel,panel);

        const stats=element('details');
        this.stats=element('p','','muted');
        const provenance=element('p',`${PUZZLES.length} офлайн-задач из открытой базы Lichess (CC0).`,'muted');
        stats.append(element('summary','Мой прогресс'),this.stats,provenance);
        this.host.append(modes,this.rushSetup,this.stage,stats);
        this.render();
    }

    get usable() { return !this.checker&&this.active&&this.viewVisible&&this.available(); }
    get rated() { return this.progress.theme==='all'&&this.progress.difficulty==='adaptive'; }
    get attempt() { return this.mode==='rush'?this.round?.attempt:this[this.mode]; }

    setActive(active) {
        this.active=active;
        const live=this.mode==='rush'&&this.round&&!this.round.reason;
        document.getElementById('resumeSprint').hidden=!live;
        if (active&&live) this.focusSprint();
        this.refreshActivity();
        this.render(true);
    }

    refreshActivity() {
        const watching=this.active&&this.viewVisible;
        if (watching&&!this.watcher) this.watcher=setInterval(()=>this.watch(),250);
        if (!watching&&this.watcher) {
            clearInterval(this.watcher);
            this.watcher=null;
        }
        this.watch();
    }

    cancelCheck() {
        this.checker?.close();
        this.checker=null;
    }

    watch() {
        if (!this.active||!this.viewVisible||!this.available()||this.mode==='daily'&&this.day!==dayKey()) this.cancelCheck();
        const usable=this.usable;
        const ended=this.updateRushClock(usable);
        const dayChanged=this.mode==='daily'&&this.day&&this.day!==dayKey();
        if (this.lastUsable!==usable||ended||dayChanged) {
            this.lastUsable=usable;
            this.render(ended||dayChanged);
        } else if (this.mode==='rush'&&this.round&&!this.round.reason) this.renderClock();
    }

    updateRushClock(usable) {
        if (!this.round||this.round.reason) return false;
        this.round.tick(performance.now(),!this.starting&&usable&&this.mode==='rush');
        if (!this.round.reason) return false;
        this.saveRushResult();
        return true;
    }

    selectMode(mode) {
        if (mode===this.mode) return;
        this.cancelCheck();
        this.mode=mode;
        this.replay=null;
        this.watch();
        this.render(true);
    }

    loadDaily() {
        const today=dayKey();
        if (this.day===today) return;
        this.day=today;
        const saved=this.progress.daily[today];
        const puzzle=dailyPuzzle(today);
        this.daily=new PuzzleAttempt(puzzle,saved?.id===puzzle.id?saved:{});
        this.messages.daily='';
        if (this.mode==='daily') this.replay=null;
    }

    loadTraining() {
        if (this.train) return;
        const {theme,difficulty,recent,rating}=this.progress;
        const pool=eligiblePuzzles(theme,difficulty);
        const available=pool.filter(puzzle=>!this.trainingSeen.has(puzzle.id));
        if (available.length===0&&pool.length) this.trainingSeen.clear();
        const target=towards[difficulty]??rating;
        const exclude=new Set([...this.trainingSeen,...recent]);
        const puzzle=pickPuzzle(pool,target,exclude)??pickPuzzle(pool,target,this.trainingSeen);
        this.train=puzzle?new PuzzleAttempt(puzzle):null;
        this.messages.train='';
        if (puzzle) {
            this.trainingSeen.add(puzzle.id);
            this.progress.recent=[puzzle.id,...recent.filter(id=>id!==puzzle.id)].slice(0,40);
            this.save();
        }
    }

    setFilter(key,value) {
        this.progress[key]=value;
        this.train=null;
        this.replay=null;
        this.save();
        this.render(true);
    }

    nextTraining() {
        if (!this.usable) return;
        if (this.train&&!this.train.finished) {
            this.train.reveal();
            this.recordStandard(this.train);
        }
        this.train=null;
        this.replay=null;
        this.render(true);
    }

    focusSprint() {
        this.starting=true;
        requestAnimationFrame(()=>{
            this.starting=false;
            if (!this.active||this.mode!=='rush'||!this.round||this.round.reason) return;
            this.boardPanel.scrollIntoView({block:'start'});
            this.updateRushClock(this.usable);
            this.renderClock();
        });
    }

    startRush() {
        if (!this.usable) return;
        this.round=new RushRound(this.progress.rush);
        this.replay=null;
        this.messages.rush='';
        this.focusSprint();
        this.render(true);
    }

    endRush() {
        if (!this.updateRushClock(this.usable)) {
            this.round.end();
            this.saveRushResult();
        }
        this.render(true);
    }

    saveRushResult() {
        const {kind,solved}=this.round;
        this.progress.best[kind]=Math.max(solved,this.progress.best[kind]);
        this.save();
    }

    async play(move) {
        if (!this.usable||this.replay||!this.attempt) return;
        const isRush=this.mode==='rush';
        if (isRush&&this.updateRushClock(true)) return this.render(true);
        const attempt=this.attempt;
        const token=uci(move), feedback={};
        if (attempt.finished) return;
        if (token!==attempt.expected) {
            const probe=new Chess(attempt.chess.fen());
            try { probe.move(moveToken(token)); } catch { return; }
            if (probe.isCheckmate()) attempt.useLine([token]);
            else {
                let engine,tail;
                try {
                    engine=new UciEngine();
                    this.checker=engine;
                    this.updateRushClock(false);
                    this.render();
                    await engine.init();
                    tail=await checkLine(engine,attempt,token,feedback);
                } catch {
                    if (engine&&engine!==this.checker) return;
                    this.cancelCheck();
                    this.updateRushClock(this.usable);
                    this.messages[this.mode]='Не удалось проверить вариант. Ошибка не засчитана. Попробуй снова.';
                    this.render();
                    return;
                }
                if (engine!==this.checker) return;
                this.cancelCheck();
                this.updateRushClock(this.usable);
                if (!this.usable||attempt!==this.attempt) return this.render();
                if (tail) attempt.useLine(tail);
            }
        }
        const result=isRush?this.round.play(move):attempt.play(move);
        if (result==='ignored') return;

        if (isRush) {
            if (result==='wrong') this.messages.rush='Есть более сильный ход. Следующая задача.';
            if (result==='solved') this.messages.rush='Решено! Следующая задача.';
            if (result==='right') this.messages.rush=`Ответ ${attempt.last.san}. Найди продолжение.`;
            if (this.round.reason||result==='solved') this.saveRushResult();
            if (result==='solved' && this.attempt!==attempt) {
                this.renderBoard(attempt.chess,{move:attempt.last,flipped:attempt.color==='b',enabled:false});
                if (this.board.animating) {
                    this.rushPreview=setTimeout(()=>this.render(true),boardMoveMs);
                    return;
                }
            }
            this.render(this.attempt!==attempt||!!this.round.reason,result==='right'?move:null);
            return;
        }

        if (result==='wrong') this.messages[this.mode]=(feedback.message||'')+(attempt.puzzle.tags.includes('mate')?'Найди мат за указанное число ходов.':'Есть более сильный ход. Попробуй ещё.');
        if (result==='solved') this.messages[this.mode]='Задача решена!';
        if (result==='right') this.messages[this.mode]=`Верно. Ответ ${attempt.last.san}. Найди продолжение.`;
        this.recordStandard(attempt);
        this.render(false,result==='right'?move:null);
    }

    hint() {
        if (!this.usable||!this.attempt||this.attempt.finished) return;
        this.attempt.hint();
        this.messages[this.mode]='Стрелка показывает ход в решении.';
        this.recordStandard(this.attempt);
        this.render();
    }

    showSolution() {
        if (!this.usable||!this.attempt) return;
        if (!this.attempt.finished) {
            this.attempt.reveal();
            this.recordStandard(this.attempt);
        }
        const {puzzle,alternative,alternativeStep}=this.attempt;
        this.openReplay(alternative?{...puzzle,custom:true,line:puzzle.line.slice(0,alternativeStep+1).concat(alternative)}:puzzle);
    }

    recordStandard(attempt) {
        const {progress}=this;
        if (!attempt.tried) {
            attempt.tried=true;
            progress.attempted++;
        }
        const clean=!attempt.wrong&&!attempt.assisted;
        if (this.mode==='train'&&this.rated&&!attempt.scored&&(!clean||attempt.finished)) {
            const before=progress.rating;
            progress.rating=ratingFor(before,attempt.puzzle.rating,clean&&attempt.finished==='solved');
            attempt.delta=progress.rating-before;
            attempt.scored=true;
        }
        if (attempt.finished==='solved'&&!attempt.credited) {
            attempt.credited=true;
            progress.solved++;
            if (clean) progress.clean++;
        }
        if (this.mode==='daily') {
            progress.daily[this.day]=attempt.snapshot();
            const days=Object.keys(progress.daily).sort().slice(0,-90);
            for (const day of days) delete progress.daily[day];
        }
        this.save();
    }

    save() {
        try { localStorage.setItem(STORE_KEY,JSON.stringify(this.progress)); }
        catch {
            if (this.storageWarning) return;
            this.storageWarning=true;
            this.say('Не удалось сохранить прогресс на устройстве.');
        }
    }

    openReplay(puzzle) {
        if (!this.usable) return;
        this.replay={puzzle,index:0,moves:positionAt(puzzle,puzzle.line.length-1).moves};
        this.render(true);
    }

    stepReplay(direction) {
        if (!this.usable||!this.replay) return;
        this.replay.index=Math.min(this.replay.moves.length-1,Math.max(0,this.replay.index+direction));
        this.render();
    }

    closeReplay() {
        this.replay=null;
        this.render(true);
    }

    renderRushSetup() {
        const round=this.round;
        this.rushTitle.textContent=round?.reason?'Итоги спринта':'Спринт';
        const record=this.progress.best[this.progress.rush];
        this.rushSummary.textContent=round?.reason
            ? `${endReasons[round.reason]} ${rushLabels[round.kind]} · Решено ${round.solved} · Ошибок ${round.failed.length} из 3. Рекорд для выбранного формата — ${record}.`
            : `${rushHint} Рекорд — ${record}.`;
        this.startButton.textContent=round?.reason?'Новый спринт':'Начать спринт';
        this.startButton.disabled=!this.usable;
        this.rushFormat.disabled=!this.usable;
        this.rushReview.replaceChildren();
        if (round?.reason) {
            round.failed.forEach((puzzle,index)=>{
                const btn=action(`Разбор ошибки №${index+1}`,()=>this.openReplay(puzzle));
                btn.disabled=!this.usable;
                this.rushReview.append(btn);
            });
        }
    }

    renderClock() {
        const round=this.round;
        if (!round) return;
        const time=round.remaining===null?'Без таймера':clockText(round.remaining);
        const state=!round.active&&!round.reason?' · Пауза':'';
        const text=`${time} · Решено ${round.solved} · Ошибок ${round.failed.length} из 3${state}`;
        if (this.rushClock.textContent!==text) this.rushClock.textContent=text;
    }

    renderBoard(chess,options) {
        this.boardPosition={chess,options};
        this.board.render(chess,options);
    }

    disableHiddenBoard() {
        const position=this.boardPosition;
        if (position?.options.enabled) this.renderBoard(position.chess,{...position.options,enabled:false,reset:true});
    }

    render(reset=false,leadMove=null) {
        clearTimeout(this.rushPreview);
        this.rushPreview=null;
        if (this.active&&this.mode==='daily') this.loadDaily();
        if (this.active&&this.mode==='train') this.loadTraining();
        for (const [mode,button] of this.modeButtons) {
            button.setAttribute('aria-pressed',String(mode===this.mode));
        }
        const usable=this.usable, isRush=this.mode==='rush', isTrain=this.mode==='train';
        const roundPlaying=Boolean(isRush&&this.round&&!this.round.reason);
        const attempt=this.attempt, replay=this.replay;
        this.modes.hidden=roundPlaying;
        this.boardPanel.classList.toggle('sprinting',roundPlaying);
        this.rushSetup.hidden=!isRush||roundPlaying||!!replay;
        if (!this.rushSetup.hidden) this.renderRushSetup();
        this.stage.hidden=isRush?!roundPlaying&&!replay:!attempt&&!isTrain;
        this.stats.textContent=`Решено ${this.progress.solved} из ${this.progress.attempted} · С первой попытки ${this.progress.clean} · Рейтинг в приложении ${this.progress.rating}. Рекорды спринта — 3 мин. ${this.progress.best['3']}, 5 мин. ${this.progress.best['5']}, без таймера ${this.progress.best.survival}.`;
        if (this.stage.hidden) return this.disableHiddenBoard();
        const task=replay?'':puzzleTask(attempt,isTrain?this.progress.theme:'all');
        this.task.hidden=!task;
        this.goal.textContent=task;
        this.help.hidden=roundPlaying&&!this.checker;
        this.help.textContent=this.checker?'Stockfish проверяет твой вариант…':
            (attempt?.wrongToken||this.messages[this.mode]?.startsWith('Не удалось проверить'))?this.messages[this.mode]:attempt?.chess.inCheck()&&!attempt.finished?'Тебе шах. Ход должен защитить короля.':
            'Нажми на фигуру, затем на поле хода.'+(attempt?.index+2<attempt?.limit?' Соперник ответит сам.':'');
        this.boardPanel.hidden=!attempt&&!replay;
        this.filters.hidden=!isTrain||!!replay;
        this.themeField.input.disabled=!usable;
        this.difficultyField.input.disabled=!usable;
        this.rushClock.hidden=!roundPlaying||!!replay;
        if (roundPlaying) this.renderClock();

        this.controls.hidden=!!replay;
        this.hintButton.hidden=isRush||!attempt||!!attempt.finished;
        this.solutionButton.hidden=isRush||!attempt;
        this.solutionButton.textContent=attempt?.finished?'Разбор решения':'Показать решение';
        this.nextButton.hidden=!isTrain||!attempt;
        this.nextButton.textContent=attempt?.finished?'Следующая задача':'Другая задача';
        this.endButton.hidden=!roundPlaying;
        for (const button of [this.hintButton,this.solutionButton,this.nextButton,this.endButton]) button.disabled=!usable;
        this.replayControls.hidden=!replay;
        this.line.hidden=!replay;

        if (replay) {
            const {puzzle,index,moves}=replay;
            const {chess,move}=positionAt(puzzle,index);
            const player=moves[0].color==='w'?'b':'w';
            this.heading.textContent=puzzle.custom?'Твой вариант':'Разбор решения';
            this.detail.textContent=index?`Полуход ${index} из ${moves.length-1}`:formatSide(player);
            this.status.textContent=index?`${move.san}${index===moves.length-1?' · Конец решения':''}`:'Стрелка показывает первый ход.';
            this.line.textContent=moves.slice(1).map(item=>item.san).join(' ');
            this.prevReplay.disabled=!usable||index===0;
            this.nextReplay.disabled=!usable||index===moves.length-1;
            this.renderBoard(chess,{move,token:index===0?puzzle.line[1]:null,flipped:player==='b',reset});
            return;
        }

        this.heading.textContent=attempt&&!attempt.finished?formatSide(attempt.color):modeLabels[this.mode];
        const progressRating=isTrain&&this.rated?` · Твой рейтинг ${this.progress.rating}`:'';
        const delta=attempt?.delta?` (${attempt.delta>0?'+':''}${attempt.delta})`:'';
        this.detail.textContent=attempt?`Рейтинг задачи ${attempt.puzzle.rating}${progressRating}${delta}`:'';
        if (attempt) {
            const defaultStatus=attempt.finished==='solved'?(attempt.puzzle.custom?'Твой вариант засчитан!':'Задача решена!'):attempt.finished==='revealed'?'Решение открыто.':'';
            this.status.textContent=defaultStatus||this.messages[this.mode];
            this.renderBoard(attempt.chess,{move:attempt.last,token:attempt.hintToken,
                threat:attempt.wrongToken,flipped:attempt.color==='b',enabled:usable&&!attempt.finished,reset,leadMove});
        } else {
            this.disableHiddenBoard();
            this.status.textContent='Для этой темы нет задач выбранной сложности.';
        }
    }
}
