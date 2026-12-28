import {Chess} from './vendor/chess.mjs';
import {PracticeBoard} from './practice-board.mjs';
import {UciEngine} from './engine.mjs';
import {uci} from './core.mjs';
import {playLine,whiteScore,formatScore,openingKey} from './review.mjs';
import {courses} from './courses.mjs';
import {describe,legal,resolveLine} from './lesson-model.mjs';

const levels=['до 800','800–1199','1200–1599','1600+'];
const styles=['','спокойный','активный','острый'];
const tier=n=>n>=1600?3:n>=1200?2:n>=800?1:0;
const el=(tag,text='',cls='')=>{
    const node=document.createElement(tag);node.textContent=text;node.className=cls;return node;
};
function button(text,action,cls=''){
    const b=el('button',text,cls);b.onclick=action;return b;
}
export class School {
    constructor({host,available,bookPromise}){
        this.available=available;
        this.host=host;
        this.game=new Chess();
        this.book={};
        this.catalog=[];
        host.innerHTML=`
        <div class="library">
          <h2>Дебюты и гамбиты</h2>
          <div class="libraryTabs"><button>Уроки</button><button>Справочник</button></div>
          <div class="courseControls">
            <label>Мой Эло<input class="elo" inputmode="numeric" type="number" min="0" max="3500" placeholder="Все уровни"></label>
            <label>Сторона<select class="side"><option value="">Обе</option><option value="w">Белые</option><option value="b">Чёрные</option></select></label>
          </div>
          <label class="check"><input type="checkbox" class="gambits">Только гамбиты</label>
          <input type="search" class="query" aria-label="Поиск по названию" placeholder="Например, итальянская">
          <p class="muted schoolCount"></p><div class="shelf"></div>
        </div>
        <div class="reader" hidden>
          <button class="libraryBack">‹ К списку</button>
          <h2></h2><p class="idea"></p>
          <details class="plans"><summary>План и опасности</summary><p></p><p></p></details>
          <label class="branchLabel">Сценарий<select class="branch"></select></label>
          <article>
            <div class="schoolTurn"></div><div class="quizGoal task-card" hidden>Повтори выбранный вариант по памяти. Ходи по очереди за белых и чёрных до конца линии.</div><div class="schoolBoard"></div>
            <div class="bookNav"><button aria-label="К началу">«</button><button>Назад</button><button class="primary">Дальше</button><button aria-label="Перевернуть">↻</button></div>
            <p class="schoolText" role="status"></p><p class="outcome"></p>
            <div class="schoolTools"><button>Повторить</button><button>Разобрать</button></div>
            <div class="evaluations"></div>
            <details class="answers"><summary></summary><p class="muted">◆ — есть в справочнике. Нажми ход, чтобы продолжить с него.</p><div></div></details>
            <p class="notation muted"></p>
          </article>
          <details><summary>Как читать ходы</summary><p>Буквы от a до h обозначают вертикали, цифры от 1 до 8 — горизонтали. K — король, Q — ферзь, R — ладья, B — слон, N — конь. Без буквы ходит пешка. × или x — взятие, + — шах, # — мат. O-O и O-O-O — короткая и длинная рокировка.</p></details>
        </div>`;
        const q=s=>host.querySelector(s);
        this.q=q;
        this.board=new PracticeBoard(q('.schoolBoard'),{onMove:m=>this.play(m)});
        this.elo=q('.elo');
        this.elo.value=localStorage.getItem('school.elo')||'';
        this.elo.oninput=()=>{localStorage.setItem('school.elo',this.elo.value);this.shelf()};
        this.tabs=[...host.querySelectorAll('.libraryTabs button')];
        this.tabs.forEach((b,i)=>b.onclick=()=>{this.archive=!!i;q('.query').value='';this.shelf()});
        q('.query').oninput=q('.side').onchange=q('.gambits').onchange=()=>this.shelf();
        q('.libraryBack').onclick=()=>{this.stop();q('.reader').hidden=true;q('.library').hidden=false;this.shelf();this.top()};
        q('.branch').onchange=()=>this.select(q('.branch').selectedIndex);
        const [start,back,next,flip]=host.querySelectorAll('.bookNav button');
        this.next=next;
        this.back=back;
        start.onclick=()=>this.select(this.index);
        back.onclick=()=>{this.game.undo();this.draw()};
        next.onclick=()=>{
            if(this.quiz) return this.draw('Подсказка · '+this.path[this.game.history().length].san);
            if(!this.onLine) return this.restore();
            if(this.step<this.path.length) this.play(this.path[this.step]);
        };
        flip.onclick=()=>{this.flip=!this.flip;this.draw()};
        [this.repeat,this.engineButton]=host.querySelectorAll('.schoolTools button');
        this.repeat.onclick=()=>this.select(this.index,!this.quiz);
        this.engineButton.onclick=()=>this.analyze();
        this.shelf();
        bookPromise.then(data=>{this.book=data||{};if(this.active&&this.entry)this.draw()});
        fetch('./vendor/catalogue.json').then(r=>r.json()).then(data=>{
            this.catalog=data;this.shelf();
        }).catch(()=>{this.failed=true;this.shelf()});
    }
    top(){this.host.scrollIntoView({block:'start'})}
    setActive(active){this.active=active;if(!active)this.stop();else this.refreshAvailability()}
    refreshAvailability(){
        if(this.entry && !this.q('.reader').hidden && this.enabled!==this.available())this.draw();
    }
    shelf(){
        const q=this.q, lookup=q('.query'), query=lookup.value.toLowerCase().trim();
        const side=q('.side').value, gambits=q('.gambits').checked;
        q('.courseControls').hidden=!!this.archive;
        this.tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(!!i===!!this.archive)));
        lookup.placeholder=this.archive?'Название на английском, ECO или ходы':'Найти урок';
        const list=q('.shelf');
        list.replaceChildren();
        const status=q('.schoolCount');
        if(this.archive){
            const hits=this.catalog.filter(([eco,name,line])=>(!gambits||/gambit/i.test(name))&&
                (eco+' '+name+' '+line).toLowerCase().includes(query));
            status.textContent=this.failed?'Справочник не загрузился':!this.catalog.length?'Загрузка…':
                'Найдено '+hits.length+' из '+this.catalog.length+' · названия из базы Lichess';
            let page=0;
            const more=button('Показать ещё',()=>{
                more.remove();
                for(const [eco,name,line] of hits.slice(page,page+30)){
                    const item=button(eco+' · '+name,()=>this.open({name,lines:[[eco,line,'Конец записи в справочнике. Найди ещё одно продолжение на доске.']]}),'row');
                    item.append(el('small',line));
                    list.append(item);
                }
                page+=30;
                if(page<hits.length) list.append(more);
            },'row');
            more.click();
            return;
        }
        const rank=this.elo.value===''?null:tier(+this.elo.value);
        const results=courses.filter(c=>(!side||c.side===side)&&(!gambits||c.gambit)&&c.name.toLowerCase().includes(query));
        const score=c=>rank===null?tier(c.level):Math.abs(tier(c.level)-rank)*2+Number(tier(c.level)>rank);
        results.sort((a,b)=>score(a)-score(b));
        status.textContent=results.length?(rank===null?'Введи рейтинг для подбора. ':'Сначала темы для уровня '+levels[rank]+'. ')+
            'Это оценка сложности уроков. Любой дебют можно изучать с любым рейтингом.':'Попробуй изменить фильтры.';
        let group;
        for(const c of results){
            const label=levels[tier(c.level)];
            if(group!==label) {
                group=label;
                list.append(el('h3',(rank===tier(c.level)?'Рекомендуем · ':'Эло · ')+label));
            }
            const card=button('',()=>this.open(c),'courseCard');
            card.append(el('small',(c.side==='w'?'Белые':'Чёрные')+' · '+styles[c.risk]+' стиль · '+c.lines.length+' линии'),
                el('strong',c.name),el('span',c.idea));
            const solved=c.lines.filter(([title])=>localStorage.getItem('learn.'+c.name+title)).length;
            if(solved)card.append(el('small','Повторено '+solved+' из '+c.lines.length));
            list.append(card);
        }
    }
    open(entry){
        this.entry=entry;
        this.flip=entry.side==='b';
        const q=this.q;
        q('.library').hidden=true;q('.reader').hidden=false;
        q('.reader h2').textContent=entry.name;
        q('.idea').textContent=entry.idea||'Справочная линия. Пройди ходы или сделай свой ход на любой позиции.';
        q('.plans').hidden=!entry.plan;
        q('.plans p').textContent=entry.plan||'';
        q('.plans p+p').textContent=entry.warning||'';
        q('.branchLabel').hidden=entry.lines.length===1;
        q('.branch').replaceChildren(...entry.lines.map(([name])=>el('option',name)));
        this.select(0);
        this.top();
    }
    select(index,quiz=false){
        this.index=index;
        this.quiz=quiz;
        this.path=resolveLine(this.entry.lines[index][1]);
        this.game.reset();
        this.draw();
    }
    restore(){
        const history=this.game.history({verbose:true});
        const limit=history.findIndex((m,i)=>!this.path[i]||uci(m)!==uci(this.path[i]));
        if(limit>=0)while(this.game.history().length>limit)this.game.undo();
        this.draw();
    }
    play(m){
        if(!this.enabled||!this.available()||this.game.isGameOver())return;
        if(this.quiz && uci(m)!==uci(this.path[this.step]))return this.draw('В этой линии другой ход. Попробуй ещё раз.');
        this.game.move(uci(m));
        if(this.quiz && this.game.history().length===this.path.length){
            localStorage.setItem('learn.'+this.entry.name+this.entry.lines[this.index][0],'1');
            this.quiz=false;
            return this.draw('Верно! Линия восстановлена по памяти.');
        }
        this.draw();
    }
    draw(message){
        this.stop();
        const q=this.q,g=this.game,h=g.history({verbose:true}),last=h.at(-1),end=g.isGameOver();
        this.step=h.length;
        this.enabled=this.active&&this.available();
        this.onLine=h.every((m,i)=>this.path[i]&&uci(m)===uci(this.path[i]));
        const expected=this.onLine?this.path[this.step]:null;
        this.board.render(g,{move:last,enabled:this.enabled&&!end,flipped:this.flip,token:!this.quiz&&expected?uci(expected):null});
        this.next.disabled=!this.enabled||this.onLine&&!expected;
        this.next.textContent=this.quiz?'Намёк':!this.onLine?'К развилке':expected?'Далее · '+expected.san:'Пройдено';
        this.back.disabled=!this.step;
        this.repeat.textContent=this.quiz?'Выйти из повтора':'Повторить';
        this.engineButton.disabled=this.quiz||!this.enabled||end;
        q('.quizGoal').hidden=!this.quiz;
        q('.schoolTurn').textContent=(end?'Конец партии':g.turn()==='w'?'Ход белых':'Ход чёрных')+
            ' · '+(this.onLine?this.step+' / '+this.path.length:'своя ветка');
        q('.schoolText').textContent=message||(this.quiz?'Повтори линию за обе стороны.':g.isDraw()?'Ничья.':describe(last));
        q('.outcome').textContent=this.onLine&&!expected?this.entry.lines[this.index][2]:
            this.quiz?'':this.book[openingKey(g.fen())]?.[0]||(!this.onLine?'Сравни продолжения кнопкой «Разобрать».':'');
        q('.notation').textContent=h.map((m,i)=>(i%2?'':(i/2+1)+'. ')+m.san).join(' ');
        const choices=end?[]:legal(g,this.book);
        q('.answers').hidden=this.quiz||end;
        q('.answers summary').textContent='Все ответы · '+choices.length;
        q('.answers div').replaceChildren(...choices.map(({move,known,name})=>{
            const b=button((known?'◆ ':'')+move.san,()=>this.play(move));
            b.title=name||move.from+' → '+move.to;
            return b;
        }));
    }
    stop(){
        this.engine?.close();
        this.engine=null;
        this.q('.evaluations').replaceChildren();
    }
    async analyze(){
        if(!this.enabled||!this.available()||this.quiz||this.engine)return;
        const out=this.q('.evaluations');
        out.textContent='Stockfish сравнивает ходы…';
        const fen=this.game.fen();
        let engine;
        try{
            engine=this.engine=new UciEngine();
            await engine.init();
            const lines=await engine.evaluate(fen,12,{count:3});
            if(this.engine!==engine)return;
            out.replaceChildren(el('p','Оценка за белых · глубина 12. Нажми вариант, чтобы сыграть первый ход.','muted'));
            for(const l of lines){
                const moves=playLine(Chess,fen,l.pv.slice(0,6));
                if(!moves.length)continue;
                out.append(button(formatScore(whiteScore(l,this.game.turn()))+' · '+moves.map(m=>m.san).join(' '),()=>this.play(moves[0]),'row'));
            }
        } catch {if(this.engine===engine)out.textContent='Не удалось рассчитать варианты. Попробуй снова.'}
        finally {engine?.close();if(this.engine===engine)this.engine=null}
    }
}
