import {Chess} from './vendor/chess.mjs';
import {PracticeBoard} from './practice-board.mjs';
import {uci} from './core.mjs';
import {continuations} from './mobile.mjs';

export class Book {
    constructor({host,available,bookPromise}) {
        this.available=available;
        this.game=new Chess();
        host.innerHTML=`<article><h2>Дебютный тренажёр</h2>
            <div class="task-card" aria-live="polite"></div><div class="bookBoard"></div><p role="status">Загружаю дебюты…</p>
            <div class="practice-actions"><button>Назад</button><button>Сначала</button>
            <button>Запомнить линию</button><button>Повторить</button><button>Подсказка</button></div>
            <p class="muted"></p><div class="bookMoves"></div></article>`;
        this.task=host.querySelector('.task-card');
        this.info=host.querySelector('[role=status]');
        this.line=host.querySelector('.muted');
        this.list=host.querySelector('.bookMoves');
        const [back,start,save,repeat,hint]=host.querySelectorAll('button');
        this.buttons={back,start,save,repeat,hint};
        this.board=new PracticeBoard(host.querySelector('.bookBoard'),{onMove:m=>this.play(m)});
        back.onclick=()=>{this.game.undo();this.draw()};
        start.onclick=()=>{this.training=null;this.game.reset();this.draw()};
        save.onclick=()=>{
            const moves=this.game.history({verbose:true}).map(uci);
            try {
                localStorage.setItem('book.line',JSON.stringify(moves));
                this.draw('Линия сохранена. Нажми «Повторить», чтобы сыграть её за обе стороны.');
            } catch {this.info.textContent='Не удалось сохранить линию.'}
        };
        repeat.onclick=()=>{
            try {
                const moves=JSON.parse(localStorage.getItem('book.line'));
                const check=new Chess();
                if (!Array.isArray(moves)||!moves.length) throw Error();
                moves.forEach(m=>check.move(m));
                this.training=moves;
                this.game.reset();
                this.draw();
            } catch {this.info.textContent='Сначала сохрани вариант на доске.'}
        };
        hint.onclick=()=>this.draw('',this.training[this.game.history().length]);
        bookPromise.then(data=>{this.data=data||{};this.draw()});
    }
    setActive(active) {this.active=active;this.draw()}
    refreshAvailability() {
        if (this.enabled!==!!(this.active && this.available() && this.data)) this.draw();
    }
    play(move) {
        if (!this.enabled || !this.available()) return;
        const index=this.game.history().length;
        if (this.training && this.training[index]!==uci(move)) {
            this.draw('В сохранённой линии другой ход. Попробуй ещё раз.');
            return;
        }
        this.game.move(uci(move));
        if (this.training && index+1===this.training.length) {
            this.training=null;
            this.draw('Верно! Линия восстановлена по памяти.');
        } else this.draw();
    }
    draw(message,token) {
        this.enabled=!!(this.active && this.available() && this.data);
        const moves=this.game.history({verbose:true});
        const side=this.game.turn()==='w'?'Ход белых':'Ход чёрных';
        this.task.textContent=this.training
            ? side+' · '+(moves.length+1)+' из '+this.training.length+'. Повтори сохранённый вариант по памяти за обе стороны.'
            : this.game.isGameOver()?'Партия завершена. Сохрани линию или начни заново.'
            : side+'. Сыграй вариант за обе стороны, нажми «Запомнить линию», затем «Повторить».';
        this.board.render(this.game,{move:moves.at(-1),enabled:this.enabled,token});
        for (const b of Object.values(this.buttons)) b.disabled=!this.enabled;
        this.buttons.back.disabled=this.buttons.save.disabled=!moves.length || !this.enabled;
        this.buttons.save.hidden=!!this.training;
        this.buttons.hint.hidden=!this.training;
        this.line.textContent=moves.map(m=>m.san).join(' ');
        this.list.replaceChildren();
        if (!this.enabled) return;
        if (this.training) {
            this.info.textContent=message||'Повтори вариант · '+moves.length+' из '+this.training.length+
                (this.game.turn()==='w'?' · ход белых':' · ход чёрных');
            return;
        }
        const options=continuations(this.game,this.data);
        const position=this.game.fen().split(' ').slice(0,4).join(' ');
        this.info.textContent=message||this.data[position]?.[0]||
            (options.length?'Сделай ход на доске или выбери продолжение.':'Продолжений в базе нет. Можешь добавить свои ходы.');
        for (const {move,name} of options) {
            const b=document.createElement('button');
            b.className='row';
            b.textContent=move.san+(name?' · '+name:'');
            b.onclick=()=>this.play(move);
            this.list.append(b);
        }
    }
}
