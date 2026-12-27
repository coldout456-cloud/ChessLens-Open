import {Chess,SQUARES} from './vendor/chess.mjs';
import {uci} from './core.mjs';
import {openingKey} from './review.mjs';
const pieces={p:'пешка',n:'конь',b:'слон',r:'ладья',q:'ферзь',k:'король'};
export function resolveLine(line){
    const c=new Chess();
    return line.split(/\s+/).map(m=>c.move(m));
}
export function legal(c,book){
    const choices=book[openingKey(c.fen())]?.[1]||[];
    return c.moves({verbose:true}).map(move=>({move,known:choices.includes(uci(move)),
        name:book[openingKey(move.after)]?.[0]})).sort((a,b)=>Number(b.known)-Number(a.known));
}
export function describe(move){
    if (!move) return 'Белые начинают. Выбери ход на доске или пройди линию по шагам.';
    const c=new Chess(move.after);
    if(c.isCheckmate()) return move.san+' — мат. '+(move.color==='w'?'Белые':'Чёрные')+' победили.';
    if(c.isStalemate()) return 'Пат. У соперника нет хода и нет шаха. Ничья.';
    const notes=[(move.color==='w'?'Белые':'Чёрные')+' · '+pieces[move.piece]+' '+move.from+' → '+move.to+'.'];
    if(move.captured) notes.push('Снята фигура соперника ('+pieces[move.captured]+').');
    if(move.promotion) notes.push('После превращения на доске '+pieces[move.promotion]+'.');
    if(move.san.startsWith('O-O')) notes.push('Рокировка уводит короля с вертикали e и вводит ладью в игру.');
    if(c.inCheck()) notes.push('Шах. Следующий ход обязан защитить короля.');
    const targets=[],center=[],guard=[];
    for(const s of SQUARES){
        if(!c.attackers(s,move.color).includes(move.to)) continue;
        const p=c.get(s);
        if(p && p.color!==move.color) targets.push(pieces[p.type]+' '+s);
        if(p?.color===move.color) guard.push(s);
        if(/^[de][45]$/.test(s)) center.push(s);
    }
    if(targets.length) notes.push('Под ударом — '+targets.join(', ')+'.');
    if(center.length) notes.push('Контроль центра — '+center.join(', ')+'.');
    if(guard.length) notes.push('Под защитой — '+guard.join(', ')+'.');
    if(c.isAttacked(move.to,c.turn()) && move.piece!=='k') notes.push('Соперник тоже контролирует '+move.to+'. Проверь, выгоден ли размен.');
    return notes.join(' ');
}
