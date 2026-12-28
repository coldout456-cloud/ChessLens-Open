import {squareOrder} from './core.mjs';
import {critical,formatScore,graphValue} from './review.mjs';

const glyph = {k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'};
const names = {k:'король',q:'ферзь',r:'ладья',b:'слон',n:'конь',p:'пешка'};
const colors = {w:'белые',b:'чёрные'};
const padding = 12;
export const boardMoveMs = 185;

export function boardTransitions(previous,current,move) {
    if (!move?.from || !move.to || previous===current) return [];
    const forward=previous===move.before && current===move.after;
    const backward=previous===move.after && current===move.before;
    if (!forward && !backward) return [];
    const destinations=[[move.from,move.to]];
    if (move.from[0]==='e' && /^O-O/.test(move.san)) {
        const rank=move.from[1], short=move.to[0]==='g';
        destinations.push([(short?'h':'a')+rank,(short?'f':'d')+rank]);
    }
    return forward ? destinations : destinations.map(([from,to])=>[to,from]);
}

export function animateBoards() {
    return !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        && localStorage.getItem('chesslens.piece-motion')!=='off';
}

export function scoreSummary(score) {
    if (!score) return 'Оценка ещё не рассчитана';
    const side = Math.sign(graphValue(score));
    if (!side) return 'Равно · '+formatScore(score);
    return (side>0?'Белые':'Чёрные')+' · '+formatScore(score);
}

export function chartPly(canvas,clientX,length) {
    const bounds = canvas.getBoundingClientRect();
    const x = (clientX-bounds.left)/bounds.width*canvas.width;
    return Math.max(0,Math.min(length,Math.round((x-padding)/(canvas.width-2*padding)*length)));
}

export function paintChart(canvas,report,ply) {
    const {width:w,height:h} = canvas, ctx = canvas.getContext('2d');
    const y = s => h/2-graphValue(s)*(h/2-padding);
    const x = i => padding+i*(w-2*padding)/report.rows.length;
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle = '#26332a';
    ctx.fillRect(0,0,w,h/2);
    ctx.fillStyle = '#171d19';
    ctx.fillRect(0,h/2,w,h/2);
    ctx.strokeStyle = '#778978';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0,h/2+.5);ctx.lineTo(w,h/2+.5);ctx.stroke();
    ctx.beginPath();
    report.positions.forEach((score,i)=>i?ctx.lineTo(x(i),y(score)):ctx.moveTo(x(i),y(score)));
    ctx.lineTo(x(report.rows.length),h/2);
    ctx.lineTo(x(0),h/2);
    ctx.closePath();
    ctx.fillStyle = '#859f7949';
    ctx.fill();
    ctx.beginPath();
    report.positions.forEach((score,i)=>i?ctx.lineTo(x(i),y(score)):ctx.moveTo(x(i),y(score)));
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#b7dca2';
    ctx.stroke();
    report.rows.forEach((row,i)=>{
        if (!critical.has(row.key)) return;
        const px=x(i+1), py=y(report.positions[i+1]);
        ctx.fillStyle = '#ffbb88';
        ctx.beginPath();ctx.arc(px,py,4,0,Math.PI*2);ctx.fill();
    });
    const selectedX=x(ply), selectedY=y(report.positions[ply]);
    ctx.strokeStyle='#e7efdf';ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(selectedX,0);ctx.lineTo(selectedX,h);ctx.stroke();
    ctx.fillStyle='#ffdc96';ctx.beginPath();ctx.arc(selectedX,selectedY,6,0,Math.PI*2);ctx.fill();
}

export function paintBar(canvas,score,flipped) {
    const {width,height} = canvas, ctx = canvas.getContext('2d');
    const share = .5+graphValue(score)*.47;
    const boundary = (flipped ? share : 1-share)*height;
    ctx.fillStyle=flipped?'#e7ebd8':'#202620';ctx.fillRect(0,0,width,boundary);
    ctx.fillStyle=flipped?'#202620':'#e7ebd8';ctx.fillRect(0,boundary,width,height-boundary);
    ctx.fillStyle='#cf9e61';ctx.fillRect(0,boundary-1,width,2);
    canvas.setAttribute('aria-label',scoreSummary(score));
}

export function arrowOn(canvas,order,token,threat) {
    const {width,height} = canvas, ctx = canvas.getContext('2d');
    ctx.clearRect(0,0,width,height);
    drawArrow(ctx,width,order,threat,'#f77b70');
    drawArrow(ctx,width,order,token,'#ffcd75');
}

function drawArrow(ctx,width,order,token,color) {
    if (!token) return;
    const from = order.indexOf(token.slice(0,2)), to = order.indexOf(token.slice(2,4)), cell = width/8;
    if (from<0 || to<0 || from===to) return;
    const x = i=>(i%8+.5)*cell, y = i=>(Math.floor(i/8)+.5)*cell;
    const rad = Math.atan2(y(to)-y(from),x(to)-x(from));
    ctx.save();ctx.translate(x(from),y(from));ctx.rotate(rad);
    const end=Math.hypot(x(to)-x(from),y(to)-y(from))+cell*.16;
    const head=cell*.31, shaft=cell*.075;
    ctx.beginPath();
    ctx.moveTo(cell*.13,-shaft);ctx.lineTo(end-head,-shaft);ctx.lineTo(end-head,-head*.58);
    ctx.lineTo(end,0);ctx.lineTo(end-head,head*.58);ctx.lineTo(end-head,shaft);
    ctx.lineTo(cell*.13,shaft);ctx.closePath();
    ctx.strokeStyle='#352000';ctx.lineWidth=3;ctx.stroke();
    ctx.fillStyle=color;ctx.fill();ctx.restore();
}

export class ReviewBoard {
    constructor(board,arrows,choose) {
        this.board=board;
        this.arrows=arrows;
        this.animations=new Map();
        this.squares = Array.from({length:64},()=>{
            const cell=document.createElement('button'), piece=document.createElement('span');
            const rank=document.createElement('span'), file=document.createElement('span');
            cell.type='button';
            piece.className='piece';
            cell.addEventListener('click',()=>choose(cell.dataset.square));
            cell.append(piece,rank,file);
            board.append(cell);
            return {cell,piece,rank,file};
        });
    }

    render(chess,{flipped,move,token,threat,from,targets,enabled,grade,hintSquare,reset=false}) {
        const order=squareOrder(flipped);
        const fen=chess.fen(), changed=this.fen!==fen || this.flipped!==flipped || reset;
        const currentMove=boardTransitions(this.fen,fen,move);
        const transitions=changed && this.flipped===flipped && !reset && animateBoards()
            ? (currentMove.length?currentMove:boardTransitions(this.fen,fen,this.lastMove)) : [];
        if (changed) this.stopAnimation();
        for (const [i,square] of order.entries()) {
            const {cell,piece,rank,file}=this.squares[i], p=chess.get(square);
            cell.className='square '+((Math.floor(i/8)+i%8)%2?'dark':'light');
            if (move?.from===square || move?.to===square) cell.classList.add('mark');
            if (from===square) cell.classList.add('picked');
            if (targets?.has(square)) cell.classList.add('target');
            if (hintSquare===square) cell.classList.add('hint-square');
            if (this.animations.has(cell)) cell.classList.add('animating');
            if (grade && move?.to===square) cell.dataset.grade=grade;
            else delete cell.dataset.grade;
            cell.dataset.square=square;
            cell.tabIndex=enabled?0:-1;
            cell.setAttribute('aria-disabled',String(!enabled));
            cell.setAttribute('aria-label',square+(p?' '+colors[p.color]+', '+names[p.type]:'')+
                (targets?.has(square)?', доступный ход':''));
            piece.className='piece'+(p?(p.color==='w'?' white':' black'):'');
            piece.dataset.kind=p?.type||'';
            piece.textContent=p?glyph[p.type]:'';
            rank.className='board-rank'; rank.textContent=i%8===0?square[1]:'';
            file.className='board-file'; file.textContent=i>=56?square[0]:'';
        }
        for (const [from,to] of transitions) this.animateMove(order,from,to);
        this.fen=fen;
        this.flipped=flipped;
        this.lastMove=move;
        arrowOn(this.arrows,order,token,threat);
    }

    animateMove(order,from,to) {
        const source=this.squares[order.indexOf(from)]?.cell;
        const destination=this.squares[order.indexOf(to)];
        if (!source || !destination?.piece.animate || !destination.piece.textContent) return;
        const {cell,piece}=destination;
        const a=source.getBoundingClientRect(), b=cell.getBoundingClientRect();
        if (!a.width || !b.width) return;
        cell.classList.add('animating');
        const motion=piece.animate([{transform:`translate(${a.left-b.left}px,${a.top-b.top}px)`},{transform:'translate(0,0)'}],
            {duration:boardMoveMs,easing:'cubic-bezier(.15,.7,.25,1)'});
        this.animations.set(cell,motion);
        const end=()=>{
            if (this.animations.get(cell)===motion) {
                this.animations.delete(cell);
                cell.classList.remove('animating');
            }
        };
        motion.addEventListener('finish',end,{once:true});
        motion.addEventListener('cancel',end,{once:true});
    }

    stopAnimation() {
        for (const [cell,motion] of this.animations) {
            cell.classList.remove('animating');
            motion.cancel();
        }
        this.animations.clear();
    }
}
