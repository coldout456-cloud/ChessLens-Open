import {Chess} from './vendor/chess.mjs';
import {animateBoards,boardMoveMs,boardTransitions,ReviewBoard} from './review-graphics.mjs';
import {squareOrder} from './core.mjs';

const promotionNames={q:'Ферзь',r:'Ладья',b:'Слон',n:'Конь'};
const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};

export class PracticeBoard {
    constructor(parent,{onMove}) {
        this.onMove=onMove;
        this.stage=document.createElement('div');
        this.stage.className='board-stack practice-board';
        const board=document.createElement('div');
        board.className='board';
        board.setAttribute('role','group');
        board.setAttribute('aria-label','Шахматная доска');
        const arrows=document.createElement('canvas');
        arrows.className='board-arrows';
        arrows.width=arrows.height=640;
        arrows.setAttribute('aria-hidden','true');
        this.stage.append(board,arrows);
        parent.append(this.stage);
        this.view=new ReviewBoard(board,arrows,square=>this.choose(square));
        this.dialog=this.promotionDialog();
        parent.append(this.dialog);
        this.board=board;
        board.addEventListener('keydown',event=>this.navigate(event));
    }

    render(chess,{move=null,token=null,threat=null,flipped=false,enabled=false,reset=false,hintSquare=null,showTargets=true,leadMove=null}={}) {
        const fen=chess.fen(), changed=fen!==this.fen || reset;
        if (changed || !enabled) {
            this.selected=null;
            this.pending=null;
            if (this.dialog.open) this.dialog.close();
        }
        if (changed || enabled!==this.enabled) this.legal=enabled?chess.moves({verbose:true}):[];
        this.fen=fen;
        this.chess=chess;
        this.enabled=enabled;
        this.options={move,token,threat,flipped,enabled,hintSquare};
        this.showTargets=showTargets;
        if (this.sequence && !changed && enabled && this.view.flipped===flipped && animateBoards()) return;
        this.stopSequence();
        if (!reset && leadMove && this.view.flipped===flipped && animateBoards()
            && boardTransitions(this.view.fen,leadMove.after,leadMove).length
            && boardTransitions(leadMove.after,fen,move).length) {
            this.view.render(new Chess(leadMove.after),{move:leadMove,flipped,enabled:false});
            if (this.animating) {
                this.sequence=setTimeout(()=>{
                    this.sequence=null;
                    this.draw();
                },boardMoveMs);
                return;
            }
        }
        this.draw(reset);
    }

    get animating() {return this.view.animations.size>0;}

    stopSequence() {clearTimeout(this.sequence);this.sequence=null;}

    draw(reset=false) {
        const targets=this.showTargets?new Set(this.legal.filter(move=>move.from===this.selected).map(move=>move.to)):undefined;
        this.view.render(this.chess,{...this.options,from:this.selected,targets,reset});
        const cells=this.view.squares.map(entry=>entry.cell);
        const focused=cells.find(cell=>cell===document.activeElement);
        const firstMovable=cells.find(cell=>this.legal.some(move=>move.from===cell.dataset.square));
        for (const cell of cells) cell.tabIndex=-1;
        if (this.enabled) (focused||firstMovable||cells[0]).tabIndex=0;
    }

    navigate(event) {
        const direction=directions[event.key];
        if (!this.enabled || this.sequence || !direction) return;
        const order=squareOrder(this.options.flipped), index=order.indexOf(event.target.dataset.square);
        if (index<0) return;
        event.preventDefault();
        const x=Math.max(0,Math.min(7,index%8+direction[0]));
        const y=Math.max(0,Math.min(7,Math.floor(index/8)+direction[1]));
        const next=this.view.squares[y*8+x].cell;
        event.target.tabIndex=-1;
        next.tabIndex=0;
        next.focus({preventScroll:true});
    }

    choose(square) {
        if (!this.enabled || this.sequence || this.dialog.open) return;
        if (square===this.selected) {
            this.selected=null;
            return this.draw();
        }
        const moves=this.legal.filter(move=>move.from===this.selected && move.to===square);
        if (moves.length===1) return this.commit(moves[0]);
        if (moves.length>1) {
            this.pending=moves;
            this.dialog.returnValue='';
            this.dialog.showModal();
            return;
        }
        this.selected=this.legal.some(move=>move.from===square)?square:null;
        this.draw();
    }

    commit(move) {
        this.selected=null;
        this.draw();
        this.onMove(move);
    }

    promotionDialog() {
        const dialog=document.createElement('dialog'), title=document.createElement('h2'), form=document.createElement('form');
        title.textContent='Превращение пешки';
        form.method='dialog';
        form.className='practice-actions';
        for (const [value,name] of [...Object.entries(promotionNames),['','Отмена']]) {
            const button=document.createElement('button');
            button.value=value;
            button.textContent=name;
            form.append(button);
        }
        dialog.append(title,form);
        dialog.addEventListener('close',()=>{
            const move=this.pending?.find(candidate=>candidate.promotion===dialog.returnValue);
            this.pending=null;
            if (this.enabled && move) this.commit(move);
        });
        return dialog;
    }

    destroy() {
        this.enabled=false;
        this.pending=null;
        this.stopSequence();
        this.view.stopAnimation();
        if (this.dialog.open) this.dialog.close();
        this.dialog.remove();
        this.stage.remove();
    }
}
