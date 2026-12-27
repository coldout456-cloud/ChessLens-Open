import {uci} from './core.mjs';
import {Chess} from './vendor/chess.mjs';

export const BOT_LEVELS = [
    {id:'brook',name:'Ручей',level:'Начальный',skill:0,depth:4,description:'Считает недалеко и иногда оставляет шанс исправить ошибку.'},
    {id:'wind',name:'Ветер',level:'Любитель',skill:3,depth:5,description:'Считает до пяти полуходов с пониженной силой.'},
    {id:'lake',name:'Озеро',level:'Клубный',skill:6,depth:7,description:'Считает до семи полуходов. Следи за незащищёнными фигурами.'},
    {id:'quartz',name:'Кварц',level:'Средний',skill:9,depth:8,description:'Замечает больше тактических угроз и сильнее отвечает на ошибки.'},
    {id:'ridge',name:'Хребет',level:'Сильный',skill:15,depth:10,description:'Считает до десяти полуходов и редко пропускает простые комбинации.'},
    {id:'pole',name:'Полюс',level:'Продвинутый',skill:20,depth:12,description:'Считает глубже и выбирает лучший найденный ход.'}
];

const winResult = color => color === 'w' ? '1-0' : '0-1';
const other = color => color === 'w' ? 'b' : 'w';
const draw = reason => ({reason,result:'1/2-1/2'});

export function newBotGame(botId,side,{random=Math.random,startedAt=Date.now()}={}) {
    const bot=BOT_LEVELS.find(level=>level.id===botId);
    if (!bot || !['w','b','random'].includes(side) || !Number.isInteger(startedAt)) throw Error('Некорректные настройки партии');
    if (side==='random') side=random()<.5?'w':'b';
    const chess=new Chess();
    const day=new Date(startedAt).toISOString().slice(0,10).replaceAll('-','.');
    chess.setHeader('Event','ChessLens — партия с ботом');
    chess.setHeader('Site','ChessLens');
    chess.setHeader('Date',day);
    chess.setHeader('White',side==='w'?'Игрок':bot.name);
    chess.setHeader('Black',side==='b'?'Игрок':bot.name);
    chess.setHeader('Result','*');
    return {bot,side,startedAt,chess,start:chess.fen(),moves:[],outcome:null};
}

export function finishBotGame(game,decision) {
    if (game.outcome) return game.outcome;
    const {chess}=game;
    let outcome;
    if (chess.isCheckmate()) outcome={reason:'checkmate',result:winResult(other(chess.turn()))};
    else if (chess.isStalemate()) outcome=draw('stalemate');
    else if (chess.isInsufficientMaterial()) outcome=draw('material');
    else if (chess.isThreefoldRepetition()) outcome=draw('repetition');
    else if (chess.isDrawByFiftyMoves()) outcome=draw('fifty-moves');
    else if (decision==='resigned') {
        const winner=other(game.side);
        const hasNonKingPiece=chess.board().some(rank=>rank.some(piece=>piece?.color===winner && piece.type!=='k'));
        outcome=hasNonKingPiece ? {reason:decision,result:winResult(winner)} : draw('resigned-material');
    } else if (decision==='agreed' && game.moves.length>=2) outcome=draw(decision);

    if (!outcome) return null;
    game.outcome=outcome;
    chess.setHeader('Result',outcome.result);
    return outcome;
}

export function playBotGameMove(game,token) {
    if (game.outcome) return null;
    const move=game.chess.moves({verbose:true}).find(candidate=>uci(candidate)===token);
    if (!move) return null;
    game.chess.move(move);
    game.moves.push(move);
    finishBotGame(game);
    return move;
}

export function acceptsDraw(line) {
    return line?.kind==='cp' && Number.isFinite(line.value) && Math.abs(line.value)<=35;
}

export function saveBotGame(game) {
    return JSON.stringify({version:1,bot:game.bot.id,side:game.side,startedAt:game.startedAt,
        moves:game.moves.map(uci),ending:game.outcome?.reason??null});
}

export function restoreBotGame(saved) {
    if (!saved) return null;
    try {
        const data=JSON.parse(saved);
        if (data?.version!==1 || !['w','b'].includes(data.side) || !Array.isArray(data.moves)
            || !Number.isInteger(data.startedAt)) return null;
        const game=newBotGame(data.bot,data.side,{startedAt:data.startedAt});
        for (const token of data.moves) {
            if (!playBotGameMove(game,token)) return null;
        }
        if (data.ending==='resigned' || data.ending==='resigned-material') finishBotGame(game,'resigned');
        else if (data.ending==='agreed') finishBotGame(game,'agreed');
        return (game.outcome?.reason??null)===data.ending ? game : null;
    } catch {return null;}
}
