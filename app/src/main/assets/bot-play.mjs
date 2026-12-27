import {tip} from './mobile.mjs';
import {acceptsDraw,BOT_LEVELS,finishBotGame,newBotGame,playBotGameMove,restoreBotGame,saveBotGame} from './bot-model.mjs';
import {uci} from './core.mjs';
import {UciEngine} from './engine.mjs';
import {PracticeBoard} from './practice-board.mjs';
import {Chess} from './vendor/chess.mjs';

const gameKey='practice.bot-game';
const coachKey='practice.bot-coach';
const coaching=[['none','Без подсказок'],['piece','Подсказать фигуру'],['move','Подсказать ход'],['coach','Тренер · объяснять каждый ход']];
const drawMessages={
    stalemate:'Ничья. Пат, ходов нет и шаха нет.',
    material:'Ничья. Фигур для мата не хватает.',
    repetition:'Ничья. Позиция повторилась трижды.',
    'fifty-moves':'Ничья. Прошло 50 ходов без взятия и без хода пешкой.',
    'resigned-material':'Ничья. Ты сдался, а у бота остался только король.',
    agreed:'Ничья по соглашению.'
};

function node(tag,text,className) {
    const element=document.createElement(tag);
    if (text) element.textContent=text;
    if (className) element.className=className;
    return element;
}

function action(text,run,className) {
    const button=node('button',text,className);
    button.type='button';
    button.onclick=run;
    return button;
}

function picker(label,options) {
    const element=node('label',label), select=node('select');
    for (const [value,text] of options) {
        const option=node('option',text);
        option.value=value;
        select.append(option);
    }
    element.append(select);
    return {element,select};
}

function savedValue(key) {
    try {return localStorage.getItem(key);} catch {return null;}
}

function storeValue(key,value) {
    try {localStorage.setItem(key,value);return true;} catch {return false;}
}

function resultText(game) {
    const {reason,result}=game.outcome;
    if (reason==='resigned') return `Ты сдался. ${game.bot.name} побеждает.`;
    if (reason==='checkmate') return (result==='1-0')===(game.side==='w') ? 'Мат. Ты победил!' : `Мат. ${game.bot.name} побеждает.`;
    return drawMessages[reason];
}

export class BotPlay {
    constructor({host,available,onGame}) {
        Object.assign(this,{host,available,onGame,active:false,permitted:false,notice:'',job:null});
        this.game=restoreBotGame(savedValue(gameKey));
        this.setupOpen=!this.game;
        this.preview=new Chess();
        this.build();
        this.render();
        this.onVisibility=()=>this.refreshAvailability();
        document.addEventListener('visibilitychange',this.onVisibility);
    }

    build() {
        const split=node('div',null,'practice-split');
        const boardPanel=node('section',null,'practice-board-panel');
        this.status=node('p',null,'practice-status');
        this.status.setAttribute('role','status');
        boardPanel.append(this.status);
        this.board=new PracticeBoard(boardPanel,{onMove:move=>this.humanMove(move)});
        this.lastMove=node('p',null,'muted');
        this.saveStatus=node('p','Автосохранение недоступно. После закрытия приложения последние ходы могут потеряться.','practice-status warn');
        this.saveStatus.setAttribute('role','status');
        boardPanel.append(this.lastMove,this.saveStatus);

        const panel=node('section',null,'practice-panel');
        this.setup=node('div');
        this.opponent=picker('Соперник',BOT_LEVELS.map(bot=>[bot.id,`${bot.name} · ${bot.level.toLowerCase()}`]));
        this.side=picker('Твой цвет',[['w','Белые'],['b','Чёрные'],['random','Случайный']]);
        this.botInfo=node('p',null,'muted');
        this.opponent.select.value=this.game?.bot.id||BOT_LEVELS[0].id;
        this.side.select.value=this.game?.side||'w';
        this.opponent.select.onchange=()=>this.updateBotInfo();
        this.updateBotInfo();
        this.startButton=action('Начать партию',()=>this.start(),'primary');
        this.continueButton=action('Продолжить партию',()=>this.continueGame());
        this.setup.append(node('h2','Новая партия'),this.opponent.element,this.botInfo,this.side.element,
            this.startButton,this.continueButton);

        this.match=node('div');
        this.matchTitle=node('h2');
        this.coach=picker('Помощь на доске',coaching);
        const coach=savedValue(coachKey);
        this.coach.select.value=coaching.some(([value])=>value===coach)?coach:'none';
        this.coach.select.onchange=()=>this.changeCoaching();
        const actions=node('div',null,'practice-actions');
        this.hintButton=action('Подсказка',()=>this.search('hint'));
        this.drawButton=action('Предложить ничью',()=>this.search('draw'));
        this.resignButton=action('Сдаться',()=>this.resign());
        this.retryButton=action('Повторить ход бота',()=>this.retry());
        this.reviewButton=action('Открыть в разборе',()=>this.review(),'primary');
        this.newButton=action('Новая партия',()=>this.openSetup());
        this.restartButton=action('Начать заново',()=>this.start(true));
        actions.append(this.hintButton,this.drawButton,this.resignButton,this.retryButton,this.reviewButton,
            this.newButton,this.restartButton);
        this.rules=node('details');
        this.rules.append(node('summary','Ничья'),node('p',
            'Три повторения позиции или 50 ходов без взятия и движения пешки автоматически завершают партию вничью. Бот может принять предложение, если оценивает позицию как примерно равную.','muted'));
        this.match.append(this.matchTitle,this.coach.element,actions,this.rules);

        panel.append(this.setup,this.match);
        split.append(boardPanel,panel);
        this.host.append(split);
    }

    updateBotInfo() {
        this.botInfo.textContent=BOT_LEVELS.find(bot=>bot.id===this.opponent.select.value)?.description||'';
    }

    setActive(active) {
        this.active=active;
        this.refreshAvailability();
    }

    refreshAvailability() {
        const permitted=this.canPlay();
        if (this.permitted===permitted) return;
        this.permitted=permitted;
        if (!permitted) this.stopSearch();
        this.sync(!permitted);
    }

    canPlay() {return this.active && !document.hidden && this.available();}

    inPlay() {return this.canPlay() && !!this.game && !this.game.outcome && !this.setupOpen;}

    humanTurn() {return this.inPlay() && this.game.chess.turn()===this.game.side;}

    persist() {this.saveFailed=!storeValue(gameKey,saveBotGame(this.game));}

    start(restart=false) {
        if (!this.canPlay() || (restart && !this.game)) return;
        if (this.game?.moves.length && !this.game.outcome && !window.confirm('Заменить текущую партию?')) return;
        if (!this.canPlay()) return;
        this.stopSearch();
        const botId=restart?this.game.bot.id:this.opponent.select.value;
        const side=restart?this.game.side:this.side.select.value;
        this.game=newBotGame(botId,side);
        this.setupOpen=false;
        this.hint=null;
        this.engineError=false;
        this.notice='';
        this.persist();
        this.sync(true);
    }

    openSetup() {
        if (!this.canPlay() || !this.game) return;
        this.stopSearch();
        this.setupOpen=true;
        this.render(true);
    }

    continueGame() {
        if (!this.canPlay() || !this.game) return;
        this.setupOpen=false;
        this.sync(true);
    }

    changeCoaching() {
        if (!this.inPlay()) return;
        if (this.job?.kind==='hint') this.stopSearch();
        storeValue(coachKey,this.coach.select.value);
        this.hint=null;
        this.notice='';
        this.sync();
    }

    humanMove(move) {
        if (!this.humanTurn()) return;
        const applied=playBotGameMove(this.game,uci(move));
        if (!applied) return;
        this.stopSearch();
        this.hint=null;
        this.notice='';
        this.persist();
        this.sync();
    }

    resign() {
        if (!this.inPlay() || !window.confirm('Сдаться в этой партии?')) return;
        if (!this.inPlay()) return;
        this.stopSearch();
        finishBotGame(this.game,'resigned');
        this.persist();
        this.render(true);
    }

    retry() {
        if (!this.inPlay() || this.humanTurn() || !this.engineError) return;
        this.engineError=false;
        this.notice='';
        this.sync();
    }

    review() {
        if (!this.canPlay() || this.setupOpen || !this.game?.outcome || !this.game.moves.length) return;
        this.onGame(this.game.chess.pgn());
    }

    stopSearch() {
        const job=this.job;
        this.job=null;
        job?.engine?.close();
    }

    sync(reset=false) {
        this.render(reset);
        if (this.inPlay() && this.humanTurn() && !this.hint && !this.job &&
            this.coach.select.value==='coach' && !this.notice) this.search('hint');
        if (this.inPlay() && !this.humanTurn() && !this.job && !this.engineError) this.search('bot');
    }

    current(job) {
        return job===this.job && this.inPlay() && this.game===job.game && this.game.moves.length===job.ply;
    }

    async search(kind) {
        const botMove=kind==='bot';
        if (!this.inPlay() || this.job || this.humanTurn()===botMove) return;
        if (kind==='hint' && this.coach.select.value==='none') return;
        const game=this.game;
        if (kind==='draw' && game.moves.length<2) return;
        const job={kind,game,ply:game.moves.length};
        this.job=job;
        this.notice='';
        this.render();
        try {
            job.engine=new UciEngine();
            await job.engine.init();
            if (!this.current(job)) return;
            if (botMove && game.bot.skill<20) {
                await job.engine.run([`setoption name Skill Level value ${game.bot.skill}`,'isready'],
                    line=>line==='readyok'?true:undefined);
                if (!this.current(job)) return;
            }
            const [line]=await job.engine.evaluate(game.start,botMove?game.bot.depth:10,{paths:game.moves.map(uci)});
            if (!this.current(job)) return;
            if (!line) throw Error('Нет оценки движка');
            if (botMove) {
                if (!playBotGameMove(game,line.best)) throw Error('Нет допустимого хода');
                this.persist();
            } else if (kind==='hint') {
                this.hint=game.chess.moves({verbose:true}).find(move=>uci(move)===line.best);
                if (!this.hint) throw Error('Нет допустимого хода');
            } else if (acceptsDraw(line)) {
                finishBotGame(game,'agreed');
                this.persist();
            } else this.notice=`${game.bot.name} отклоняет ничью. Твой ход.`;
        } catch {
            if (!this.current(job)) return;
            if (botMove) {
                this.engineError=true;
                this.notice='Не удалось получить ход бота.';
            } else this.notice=kind==='hint'?'Не удалось получить подсказку.':'Не удалось проверить предложение ничьей.';
        } finally {
            job.engine?.close();
            if (job===this.job) {
                this.job=null;
                this.permitted=this.canPlay();
                if (botMove && !this.engineError && this.humanTurn()) this.sync(!this.permitted);
                else this.render(!this.permitted);
            }
        }
    }

    statusText() {
        const game=this.game;
        if (this.setupOpen) return game?'Выбери настройки новой партии.':'Выбери соперника и цвет.';
        if (game.outcome) return resultText(game);
        if (!this.canPlay()) return 'Партия на паузе.';
        if (this.notice) return this.notice;
        if (this.job?.kind==='hint') return 'Ищу подсказку…';
        if (this.job?.kind==='draw') return `${game.bot.name} оценивает позицию…`;
        if (!this.humanTurn()) return `${game.bot.name} думает…`;
        if (this.hint && this.coach.select.value==='coach') return 'Тренер · '+this.hint.san+' — '+tip(this.hint);
        if (this.hint && this.coach.select.value==='piece') return `Подсказка · попробуй фигуру на ${this.hint.from}.`;
        if (this.hint && this.coach.select.value==='move') return `Подсказка · ${this.hint.from} → ${this.hint.to} (${this.hint.san}).`;
        return game.chess.inCheck()?'Твой ход. Шах!':'Твой ход.';
    }

    render(reset=false) {
        const game=this.game, enabled=this.canPlay(), over=!!game?.outcome, human=this.humanTurn();
        const visibleGame=!!game && !this.setupOpen, coaching=this.coach.select.value;
        const last=game?.moves.at(-1);
        this.status.textContent=this.statusText();
        this.saveStatus.hidden=!this.saveFailed;
        this.lastMove.hidden=!visibleGame || !last;
        this.lastMove.textContent=last?`Последний ход · ${Math.ceil(game.moves.length/2)}${last.color==='w'?'.':'…'} ${last.san}`:'';
        this.board.render(game?.chess||this.preview,{move:last,
            token:visibleGame && human && ['move','coach'].includes(coaching) && this.hint?uci(this.hint):null,
            hintSquare:visibleGame && human && coaching==='piece'?this.hint?.from:null,
            showTargets:coaching!=='none',flipped:game?.side==='b',enabled:human,reset});
        this.setup.hidden=!this.setupOpen;
        this.match.hidden=!visibleGame;
        this.startButton.disabled=this.opponent.select.disabled=this.side.select.disabled=!enabled;
        this.continueButton.hidden=!game;
        this.continueButton.disabled=!enabled;
        this.continueButton.textContent=over?'Вернуться к партии':'Продолжить партию';
        if (!visibleGame) return;
        this.matchTitle.textContent=`${game.bot.name} · ты играешь ${game.side==='w'?'белыми':'чёрными'}`;
        this.coach.element.hidden=this.drawButton.hidden=this.resignButton.hidden=this.rules.hidden=over;
        this.coach.select.disabled=!enabled;
        this.hintButton.hidden=over || coaching==='none';
        this.hintButton.disabled=!human || !!this.job;
        this.drawButton.disabled=!human || !!this.job || game.moves.length<2;
        this.resignButton.disabled=this.newButton.disabled=this.restartButton.disabled=!enabled;
        this.retryButton.hidden=over || !this.engineError;
        this.retryButton.disabled=!enabled;
        this.reviewButton.hidden=!over || !game.moves.length;
        this.reviewButton.disabled=!enabled;
    }

    destroy() {
        this.setActive(false);
        document.removeEventListener('visibilitychange',this.onVisibility);
        this.board.destroy();
        this.host.replaceChildren();
    }
}
