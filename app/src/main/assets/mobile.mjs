import {uci} from './core.mjs';

export function completed(games) {
    return games.filter(g=>g.rules==='chess' && g.end_time>0 &&
        /(?:^|\s)(?:1-0|0-1|1\/2-1\/2)\s*$/.test(g.pgn))
        .sort((a,b)=>b.end_time-a.end_time);
}

const pieces={q:'ферзя',r:'ладью',b:'слона',n:'коня',p:'пешку',k:'короля'};
export function tip(m) {
    if (m.san.endsWith('#')) return 'Мат. У короля нет защиты.';
    if (m.san.startsWith('O-O')) return 'Рокировка уводит короля с центральной вертикали и выводит ладью.';
    const notes=[];
    if (m.captured) notes.push('Забираем '+pieces[m.captured]+'.');
    if (m.promotion) notes.push('Превращаем пешку в '+pieces[m.promotion]+'.');
    if (m.san.endsWith('+')) notes.push('Шах. Соперник обязан защитить короля.');
    if (notes.length) return notes.join(' ');
    if (/[de][45]/.test(m.to)) return 'Занимаем центр. Проверь, чем соперник может атаковать это поле.';
    if ('nb'.includes(m.piece) && /[18]/.test(m.from)) return 'Вводим лёгкую фигуру в игру. Посмотри, какие поля она контролирует.';
    return 'Сравни защиту поля '+m.to+' до и после хода. Не останется ли фигура без защиты?';
}

const key=c=>c.fen().split(' ').slice(0,4).join(' ');
export function continuations(c,book) {
    const tokens=book[key(c)]?.[1]||[];
    return c.moves({verbose:true}).filter(m=>tokens.includes(uci(m))).map(move=>({
        move,name:book[move.after.split(' ').slice(0,4).join(' ')]?.[0]||''
    })).sort((a,b)=>Number(!!b.name)-Number(!!a.name));
}
