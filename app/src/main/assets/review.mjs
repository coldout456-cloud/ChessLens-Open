import {classify, scoreCp, uci, winChance} from './core.mjs';

export const phases = {opening:'Дебют', middle:'Миттельшпиль', end:'Эндшпиль'};
export const grades = {
    brilliant:'Блестящий', great:'Сильный', best:'Лучший', excellent:'Отличный', good:'Хороший',
    book:'Теория', inaccuracy:'Неточность', mistake:'Ошибка', miss:'Упущенная возможность',
    blunder:'Грубая ошибка'
};
export const critical = new Set(['mistake','miss','blunder']);

export function whiteScore({kind,value}, turn) {
    if (kind === 'mate' && value === 0) return {kind,value,winner:turn === 'w' ? 'b' : 'w'};
    return {kind,value:value === 0 || turn === 'w' ? value : -value};
}

export function formatScore(score) {
    if (!score) return '—';
    const {value,kind,winner} = score;
    const sign = value > 0 || winner === 'w' ? '+' : value < 0 || winner === 'b' ? '−' : '';
    return kind === 'mate' ? sign+'M'+(Math.abs(value)||'') : sign+(Math.abs(value)/100).toFixed(2);
}

export function graphValue(score) {
    if (!score) return 0;
    if (score.kind === 'mate') return score.value > 0 || score.winner === 'w' ? 1 : -1;
    return Math.max(-1,Math.min(1,score.value/600));
}

export function gradeMove({best,actual,same,book=false,second,played,line=[]}) {
    const expected = winChance(scoreCp(best)), kept = winChance(scoreCp(actual));
    const metrics = classify(scoreCp(best),scoreCp(actual),same);
    let key = Object.keys(grades).find(k => grades[k] === metrics.label);
    const onlyGood = second && expected - winChance(scoreCp(second)) >= .18;
    const next = line[1], values = {p:1,n:3,b:3,r:5,q:9};
    // A conservative sacrifice heuristic: the immediate best reply takes the offered piece.
    const sacrifice = played && next?.to === played.to && next.captured === played.piece
        && values[next.captured] >= (values[played.captured] || 0) + 2;
    if (book && metrics.loss < 3 && best.kind !== 'mate' && actual.kind !== 'mate') key = 'book';
    else if (same && onlyGood && sacrifice && expected >= .57) key = 'brilliant';
    else if (same && onlyGood && expected >= .4) key = 'great';
    else if (!same && ((best.kind === 'mate' && best.value > 0 && actual.kind !== 'mate' && kept < .95)
        || (expected >= .78 && kept < .66 && kept >= .35))) key = 'miss';
    return {...metrics,key,label:grades[key]};
}

export function playLine(Chess,fen,sequence) {
    const board = new Chess(fen);
    const moves = [];
    for (const token of sequence) {
        try { moves.push(board.move(token)); }
        catch { break; }
    }
    return moves;
}

export const openingKey = fen => fen.split(' ').slice(0,4).join(' ');

export function openingFor(start,moves,headers,book) {
    let name = '', ply = 0;
    if (openingKey(start) === openingKey(newGameFen)) {
        for (const [i,move] of moves.slice(0,42).entries()) {
            const hit = book?.[openingKey(move.after)]?.[0];
            if (hit && !nameForPositionRepeated(moves,i)) {
                name = hit;
                ply = i+1;
            }
        }
    }
    return {name:headers.Opening || name || headers.ECO || '',ply};
}

const newGameFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';
function nameForPositionRepeated(moves,i) {
    const key = openingKey(moves[i].after);
    return moves.slice(0,i).some(move => openingKey(move.after) === key);
}

export function nextPhase(Chess,move,index,bookPly,previous) {
    if (previous === 'end') return 'end';
    const weights = {n:3,b:3,r:5,q:9};
    const material = new Chess(move.before).board().flat().reduce((sum,piece) => sum+(weights[piece?.type]||0),0);
    if (material <= 24) return 'end';
    if (previous === 'middle' || index >= Math.max(16,bookPly)) return 'middle';
    return 'opening';
}

export function terminalScore(board) {
    if (board.isCheckmate()) return {kind:'mate',value:0};
    return board.isDraw() ? {kind:'cp',value:0} : null;
}

export function restoreReport(Chess,report) {
    if (report.positions) return report;
    let phase;
    const rows = report.rows.map((row,index) => {
        const key = Object.keys(grades).find(k=>grades[k]===row.label)
            || gradeMove({best:row.bestEval,actual:row.actualEval,same:row.bestEval.best===row.from+row.to}).key;
        phase = nextPhase(Chess,row,index,0,phase);
        const pv = row.bestEval?.pv || [];
        const [played] = playLine(Chess,row.before,[row.san]);
        return {...row,key,phase,played:played ? uci(played) : row.from+row.to,
            lines:row.bestEval ? [{...row.bestEval,pv:pv.length?pv:[row.bestEval.best]}] : []};
    });
    const board = new Chess(rows.at(-1).after);
    const terminal = terminalScore(board);
    return {...report,rows,opening:report.headers?.Opening || report.headers?.ECO || '',
        positions:[...rows.map(r=>whiteScore(r.bestEval,r.color)),
            terminal ? whiteScore(terminal,board.turn())
                : whiteScore(rows.at(-1).actualEval,rows.at(-1).color)]};
}

export function meanAccuracy(rows,side) {
    const scores = rows.filter(r=>r.color===side && Number.isFinite(r.accuracy));
    return scores.length ? scores.reduce((sum,r)=>sum+r.accuracy,0)/scores.length : null;
}

export function summaries(rows) {
    return Object.entries(phases).flatMap(([key,label]) => {
        const moves = rows.filter(row=>row.phase===key);
        if (!moves.length) return [];
        return [{label,white:meanAccuracy(moves,'w'),black:meanAccuracy(moves,'b'),
            critical:moves.filter(r=>critical.has(r.key)).length,first:rows.indexOf(moves[0])+1}];
    });
}

export const moveLabel = row => `${row.before.split(' ')[5]}${row.color==='w'?'.':'…'} ${row.san}`;
export const moveToken = row => row.played || uci(row);
const pieceName = {p:'пешку',n:'коня',b:'слона',r:'ладью',q:'ферзя',k:'короля'};

export function explain(Chess,row) {
    const line = playLine(Chess,row.before,row.lines[0]?.pv || []);
    const actual = playLine(Chess,row.before,row.actualEval?.pv || []);
    const [best,reply] = line;
    const [,punish] = actual;
    const detail = [];
    if (row.actualEval.kind === 'mate' && row.actualEval.value === 1) detail.push('Ход ставит мат.');
    else if (row.actualEval.kind === 'mate' && row.actualEval.value < 0 && row.bestEval.value >= 0)
        detail.push(`После сыгранного хода соперник может поставить мат за ${Math.abs(row.actualEval.value)}.`);
    else if (row.bestEval.kind === 'mate' && row.bestEval.value > 0 && row.actualEval.kind !== 'mate')
        detail.push(`В позиции был форсированный мат за ${row.bestEval.value}.`);
    if (best && row.key !== 'book') {
        if (row.key === 'brilliant') detail.push(`После ${best.san} движок допускает взятие на ${reply.to} и сохраняет перевес.`);
        else if (best.captured) detail.push(`${best.san} сразу берёт ${pieceName[best.captured]} на ${best.to}.`);
        else if (best.san.endsWith('+')) detail.push(`${best.san} даёт шах.`);
        else if (best.isKingsideCastle() || best.isQueensideCastle()) detail.push(`${best.san} уводит короля с центра.`);
        else if (reply) detail.push(`На ${best.san} движок предлагает ответ ${reply.san}.`);
    }
    if (punish?.captured && critical.has(row.key))
        detail.push(`После ${row.san} ответ ${punish.san} берёт ${pieceName[punish.captured]}.`);
    if (row.key === 'book') detail.push('Эта позиция встречается в дебютной базе.');
    if (!detail.length) detail.push(row.loss < 1 ? 'Ход сохранил оценку позиции.' : 'Сравни сыгранный ход и вариант Stockfish.');
    return detail.join(' ');
}

function parseClock(value) {
    const parts = value.split(':').map(Number);
    return parts.every(Number.isFinite) ? parts.reduce((seconds,part)=>seconds*60+part,0) : null;
}

export function moveTimes(headers,moves,comments) {
    const timeControl = headers.TimeControl?.match(/^(\d+)(?:\+(\d+))?$/);
    const increment = Number(timeControl?.[2] || 0);
    const starting = moves[0]?.before.split(' ').slice(4).join(' ') === '0 1' && timeControl ? +timeControl[1] : null;
    const remaining = {w:starting,b:starting};
    const annotations = new Map(comments.map(c=>[c.fen,c.comment]));
    return moves.map(move=>{
        const comment = annotations.get(move.after) || '';
        const elapsed = comment.match(/\[%emt\s+([0-9:.]+)\]/)?.[1];
        const clock = comment.match(/\[%clk\s+([0-9:.]+)\]/)?.[1];
        const prior = remaining[move.color];
        const left = clock ? parseClock(clock) : null;
        remaining[move.color] = left;
        if (elapsed) return parseClock(elapsed);
        if (!timeControl || prior === null || left === null) return null;
        return Math.max(0,prior+increment-left);
    });
}

// Compare equal-length excerpts. Never extrapolate beyond a legal engine PV.
export function compareLines(Chess,row) {
    if (!critical.has(row.key) && row.key!=='inaccuracy') return [];
    const actual=row.actualEval?.pv, best=row.bestEval?.pv;
    const count=Math.min(6,actual?.length||0,best?.length||0);
    if (count<2 || actual[0]!==moveToken(row) || best[0]!==row.bestEval.best || actual[0]===best[0]) return [];
    const lines=[actual,best].map(pv=>playLine(Chess,row.before,pv.slice(0,count)));
    if (lines.some(line=>line.length!==count)) return [];
    const value={p:1,n:3,b:3,r:5,q:9};
    return lines.map((line,i)=>{
        const prefix=i?'Вариант Stockfish':'После сыгранного хода';
        const san=line.map(m=>m.san).join(' ');
        const last=line.at(-1);
        if (last.san.endsWith('#')) return prefix+' · '+san+' — мат '+(last.color==='w'?'чёрным.':'белым.');
        let delta=0, exchange=false;
        for (const m of line) {
            if (m.captured || m.promotion) exchange=true;
            const gain=(value[m.captured]||0)+(m.promotion?value[m.promotion]-1:0);
            delta+=m.color===row.color?gain:-gain;
        }
        const side=row.color==='w'?'белых':'чёрных';
        const change=delta?(delta>0?'+':'−')+Math.abs(delta)+' для '+side:'материальный обмен равный';
        const note=exchange?' · за эти ходы '+change:'';
        return prefix+' · '+san+note+'.';
    });
}
