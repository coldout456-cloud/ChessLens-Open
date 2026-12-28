import {homeRequest,homeReply,HomeAnalysis} from './home.mjs';
import {completed} from './mobile.mjs';
import {Chess} from './vendor/chess.mjs';
import {squareOrder,symbols,features,templates,costs,chooseMove} from './core.mjs';
import {UciEngine,buildReport} from './engine.mjs';
import {ReviewView} from './review-view.mjs';
import {PracticeWorkspace} from './practice.mjs';
const $=id=>document.getElementById(id), native=window.Android;
let selected=null, engine=null, busy=false, recognizing=false, frames=[], image=null, rect=null, drag=null;
const say=t=>$('status').textContent=t;
const bookPromise=fetch('./vendor/openings.json').then(response=>{
    if (!response.ok) throw Error('Дебютная база недоступна');
    return response.json();
}).catch(()=>null);
const review=new ReviewView({
    available:()=>!busy && !recognizing && !isRecording(),
    share:async pgn=>{
        try {
            if (native?.sharePgn) native.sharePgn(pgn);
            else if (navigator.share) await navigator.share({title:'Шахматная партия',text:pgn});
            else {await navigator.clipboard.writeText(pgn);say('PGN скопирован');}
        } catch (error) {
            if (error.name!=='AbortError') say('Не удалось поделиться PGN');
        }
    },
    say
});
const practice=new PracticeWorkspace({
    available:()=>!busy && !recognizing && !isRecording(),
    history:getHistory,bookPromise,
    username:()=>usernameInput.value,
    onOpen:openSavedReport,
    onGame:pgn=>{
        if (selectPgn(pgn)) {
            $('finished').checked=true;
            say('Партия с ботом готова к разбору');
        }
    },
    say
});
function showSetup(visible) {
    $('setup').hidden=!visible;
    $('reviewSetup').setAttribute('aria-expanded',String(visible));
}
$('reviewSetup').onclick=()=>showSetup($('setup').hidden);
const large=$('largeType');
large.checked=localStorage.getItem('largeType')==='yes';
function applySize(){document.documentElement.classList.toggle('large-type',large.checked)}
large.onchange=()=>{applySize();localStorage.setItem('largeType',large.checked?'yes':'no')};
applySize();
window.chessBack=()=>{
    const dialog=document.querySelector('dialog[open]');
    if(dialog){dialog.close();return true}
    if (!$('practice').hidden && practice.current!=='menu') {
        practice.show('menu',{focus:true});return true;
    }
    if ($('home').hidden) {tab('home');return true}
    return false;
};
function tab(id) {
    window.scrollTo(0,0);
    if (id==='profile') $('reportCount').textContent='Сохранённые разборы · '+getHistory().length;
    const section=['import','history','capture'].includes(id)?'home':id;
    document.querySelectorAll('.page').forEach(page=>page.hidden=page.id!==id);
    document.querySelectorAll('#appNav button').forEach(button=>{
        const active=button.dataset.tab===section;
        button.classList.toggle('active',active);
        if (active) button.setAttribute('aria-current','page');
        else button.removeAttribute('aria-current');
    });
    review.setActive(id==='report');
    practice.setActive(id==='practice');
    if (id==='history') {
        historyView();
        if (native?.hasGuest?.() && localStorage.getItem('usedGuest')) refreshCloud();
    }
}
document.querySelectorAll('[data-tab]').forEach(button=>button.onclick=()=>{
    if (button.dataset.tab==='practice') { say(''); practice.show('menu'); }
    tab(button.dataset.tab);
    if (button.dataset.tab==='practice') $('practiceTop').scrollIntoView({block:'start'});
});
function button(text,action,cls=''){let b=document.createElement('button');b.textContent=text;b.className=cls;b.onclick=action;return b;}
function isRecording(){return !!native?.recording();}
function refresh(){const r=isRecording();$('start').disabled=r||busy||recognizing;$('stop').disabled=!r;$('loadFrames').disabled=r||busy||recognizing;$('deleteFrames').disabled=r||recognizing;$('recognize').disabled=r||busy||recognizing;$('analyze').disabled=r||busy||recognizing||!selected;$('cancel').disabled=!busy;practice.refreshAvailability();}
setInterval(refresh,500);
const now=new Date();$('month').value=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
const usernameInput=$('username');
usernameInput.value=localStorage.getItem('username')||'';
function syncName(){
    $('profileName').value=usernameInput.value;
    $('greet').textContent=usernameInput.value.trim()?'Привет, '+usernameInput.value.trim()+'!':'Сыграем партию?';
}
syncName();
$('profileName').oninput=()=>{
    usernameInput.value=$('profileName').value;
    rememberUsername();
};
for (const key of ['theme','badge']) {
    const field=$(key);
    const saved=localStorage.getItem('chesslens.'+key);
    if ([...field.options].some(o=>o.value===saved)) field.value=saved;
    field.onchange=()=>{
        if (key==='theme') document.documentElement.dataset.theme=field.value;
        else $('avatar').textContent=field.value;
        localStorage.setItem('chesslens.'+key,field.value);
    };
    field.onchange();
}
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{
    practice.show(b.dataset.go);
    tab('practice');
    $('practiceTop').scrollIntoView({block:'start'});
});
$('online').onclick=()=>{
    if (busy || recognizing || isRecording()) return say('Сначала заверши разбор или запись');
    if (!native?.playOnline) return say('Онлайн-игра доступна в Android-приложении');
    say('');
    $('returned').hidden=false;
    $('recent').textContent=usernameInput.value.trim()?'Загрузить последние партии':'Указать ник для загрузки';
    native.playOnline();
};
$('recent').onclick=()=>{
    tab('import');
    $('month').value=new Date().toISOString().slice(0,7);
    if (usernameInput.value.trim()) $('fetch').click();
    else usernameInput.focus();
};
function rememberUsername() {
    syncName();
    const name=usernameInput.value.trim();
    if (name) localStorage.setItem('username',name);
    else localStorage.removeItem('username');
    return name;
}
usernameInput.addEventListener('input',rememberUsername);
usernameInput.addEventListener('change',rememberUsername);
$('fetch').onclick=()=>{
    if (!native) return say('API доступен в Android-приложении');
    const name=rememberUsername(), month=$('month').value;
    if (!name || !month) return say('Введи ник и месяц');
    $('fetch').disabled=true;
    say('Загрузка…');
    native.fetchGames(name,month.replace('-','/'),$('contact').value.trim());
};
function loadGame(pgn){if(busy||recognizing||isRecording())throw Error('Сначала останови текущую операцию');const g=new Chess();g.loadPgn(pgn);const moves=g.history({verbose:true});if(!moves.length)throw Error('В PGN нет ходов');return {pgn:pgn.trim(),start:moves[0].before,moves,headers:g.getHeaders(),comments:g.getComments()};}
function selectPgn(pgn){try{selected=loadGame(pgn);review.clear();showSetup(true);$('progress').value=0;$('engineStatus').textContent='';$('finished').checked=false;const h=selected.headers;$('selected').textContent=`${h.White||'Белые'} — ${h.Black||'Чёрные'} · ${selected.moves.length} полуходов · ${h.Result||'*'}`;say('Партия выбрана');tab('report');refresh();return true;}catch(e){
    if (!busy&&!recognizing&&!isRecording()) {
        selected=null;
        $('finished').checked=false;
        $('selected').textContent='Выбери другую партию';
        review.clear();
        showSetup(true);
        $('engineStatus').textContent='Не удалось загрузить партию. Проверь текст ходов.';
        refresh();
    }
    say('Партия не загружена. '+e.message);
    return false;
}}
$('usePgn').onclick=()=>selectPgn($('pgn').value);$('openPgn').onclick=()=>native?.openPgn();
window.nativeEvent=(type,value)=>{
    const reply=type.match(/^home(Ok|Fail)([0-9]+)$/);
    if (reply) return homeReply(reply[2],reply[1]==='Ok',value);
    if(type==='browserError') $('returned').hidden=true;if(type==='games'||type==='apiError')$('fetch').disabled=false;if(type==='games'){try{const games=completed(JSON.parse(value).games);const out=$('games');out.replaceChildren();for(const g of games){const b=button(`${g.white.username} — ${g.black.username}`,()=>selectPgn(g.pgn),'game');const sub=document.createElement('small');sub.textContent=`${new Date(g.end_time*1000).toLocaleString('ru-RU')} · ${g.time_class} · ${g.white.result} / ${g.black.result}`;b.append(sub);out.append(b);}say(games.length?`Загружено партий: ${games.length}`:'В архиве нет партий');}catch(e){say('Некорректный ответ API: '+e.message);}}else if(type==='pgn'){$('pgn').value=value;selectPgn(value);}else say(value);};
$('analyze').onclick=async()=>{
    if (!selected || busy || recognizing || isRecording()) return;
    if (!$('finished').checked) return say('Подтверди, что партия завершена');
    const game=selected, depth=+$('depth').value;
    busy=true;
    review.clear();
    showSetup(true);
    $('progress').value=0;
    refresh();
    try {
        const remote=$('location').value==='home';
        if (remote) localStorage.setItem('usedGuest','yes');
        engine=remote?new HomeAnalysis():new UciEngine();
        $('engineStatus').textContent='Запуск Stockfish…';
        if (!remote) await engine.init();
        const book=await bookPromise;
        const report=remote?await engine.start(game,depth,(done,total,queue)=>{
            $('progress').value=done/(total+1);
            $('engineStatus').textContent=queue?'В очереди перед тобой · '+queue:'Сервер · '+done+' из '+total+' · глубина '+depth;
        }):await buildReport(Chess,game,engine,depth,book,count=>{
            if (isRecording()) throw Error('Запись активна');
            $('progress').value=count/(game.moves.length+1);
            $('engineStatus').textContent=count===game.moves.length ? 'Проверка итоговой позиции…'
                : `Ход ${count} из ${game.moves.length} · глубина ${depth}`;
        });
        $('progress').value=1;
        $('engineStatus').textContent='Анализ завершён';
        review.show(report,book);
        showSetup(false);
        say('Анализ готов');
    } catch (error) {
        $('engineStatus').textContent=error.message;
        say(error.message);
    } finally {
        engine?.close();engine=null;busy=false;
        if (review.report) review.renderPosition();
        refresh();
    }
};
$('cancel').onclick=()=>engine?.close();
$('sample').onclick=()=>{if(busy||recognizing||isRecording())return say('Сначала останови текущую операцию');selectPgn('[Event "Тест ChessLens"]\n[White "Белые"]\n[Black "Чёрные"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1');$('depth').value='10';$('finished').checked=true;say('Тестовая завершённая партия загружена. Нажми «Начать анализ».');};
function getHistory() {
    try {
        const saved=JSON.parse(localStorage.getItem('reports')||'[]');
        return Array.isArray(saved)?saved:[];
    } catch {return [];}
}
async function openSavedReport(entry,ply=0) {
    if (busy || recognizing || isRecording()) return say('Сначала останови текущую операцию');
    try {
        const book=await bookPromise;
        selected=loadGame(entry.pgn);
        $('selected').textContent=`${entry.headers.White||'Белые'} — ${entry.headers.Black||'Чёрные'}`;
        $('finished').checked=true;
        $('engineStatus').textContent='';
        tab('report');
        review.show(entry,book);
        if (ply) review.select(ply);
        showSetup(false);
        refresh();
    } catch (error) {say('Не удалось открыть отчёт: '+error.message);}
}
$('save').onclick=()=>{
    if (!review.report) return;
    try {
        const reports=getHistory().filter(entry=>entry.pgn!==review.report.pgn);
        reports.unshift(review.report);
        localStorage.setItem('reports',JSON.stringify(reports));
        say('Отчёт сохранён');
    } catch {say('Не хватает места для истории. Удали ненужные отчёты.');}
};
let removedReport=null;
function historyView() {
    const out=$('saved'), reports=getHistory();
    out.replaceChildren();
    if (!reports.length) out.textContent='Пока нет сохранённых отчётов';
    if (removedReport) {
        const {entry,index}=removedReport;
        out.append(button('Отменить удаление последнего отчёта',()=>{
            const saved=getHistory();
            if (!saved.some(item=>item.pgn===entry.pgn)) saved.splice(index,0,entry);
            try {
                localStorage.setItem('reports',JSON.stringify(saved));
                removedReport=null;
                historyView();
            } catch {say('Не удалось восстановить отчёт. Недостаточно места.')}
        },'primary'));
    }
    for (const [i,entry] of reports.entries()) {
        const card=document.createElement('article'), title=document.createElement('h2');
        title.textContent=`${entry.headers.White||'Белые'} — ${entry.headers.Black||'Чёрные'}`;
        card.append(title,button('Открыть',()=>openSavedReport(entry)),button('Удалить',()=>{
            if (!confirm('Удалить отчёт «'+title.textContent+'» с телефона?')) return;
            const saved=getHistory();
            const index=saved.findIndex(item=>item.pgn===entry.pgn);
            if (index<0) return historyView();
            const [removed]=saved.splice(index,1);
            try {localStorage.setItem('reports',JSON.stringify(saved))}
            catch {say('Удаление не выполнено');return}
            removedReport={entry:removed,index};
            historyView();
        }));
        out.append(card);
    }
}
$('start').onclick=()=>{if(busy||recognizing||!native)return;if(confirm('Новая запись заменит предыдущие снимки. Начать?')){review.suspend();frames=[];$('calibration').hidden=true;native.startCapture();}};$('stop').onclick=()=>native?.stopCapture();$('deleteFrames').onclick=()=>{if(!isRecording()&&confirm('Удалить все снимки?')){native?.deleteFrames();frames=[];$('calibration').hidden=true;$('frameCount').textContent='Снимки удалены';}};
function loadImage(name){return new Promise((resolve,reject)=>{let im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('Не удалось открыть кадр '+name));im.src='/frames/'+name+'?t='+Date.now();});}
async function showFrame(){try{const idx=+$('frameSlider').value;$('frameIndex').textContent=`${idx+1} / ${frames.length}`;const im=await loadImage(frames[idx]);if(idx!==+$('frameSlider').value)return;image=im;const c=$('calCanvas');c.width=im.width;c.height=im.height;rect=null;drawCalibration();}catch(e){say(e.message);}}
$('loadFrames').onclick=()=>{if(!native||isRecording())return say('Сначала останови запись');frames=JSON.parse(native.frames());$('frameCount').textContent=`Кадров: ${frames.length}`;if(!frames.length)return say('Кадры недоступны. Если приложение защищает экран, используй архив Chess.com или PGN.');$('calibration').hidden=false;$('captureDone').checked=false;$('frameSlider').max=frames.length-1;$('frameSlider').value=0;showFrame();};$('frameSlider').oninput=showFrame;
const canvas=$('calCanvas');function point(e){let r=canvas.getBoundingClientRect();return [Math.max(0,Math.min(canvas.width,(e.clientX-r.left)*canvas.width/r.width)),Math.max(0,Math.min(canvas.height,(e.clientY-r.top)*canvas.height/r.height))];}
function drawCalibration(){if(!image)return;let ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);if(rect){ctx.strokeStyle='#f7ff6a';ctx.lineWidth=2;ctx.strokeRect(...rect);for(let i=1;i<8;i++){ctx.beginPath();ctx.moveTo(rect[0]+rect[2]*i/8,rect[1]);ctx.lineTo(rect[0]+rect[2]*i/8,rect[1]+rect[3]);ctx.moveTo(rect[0],rect[1]+rect[3]*i/8);ctx.lineTo(rect[0]+rect[2],rect[1]+rect[3]*i/8);ctx.stroke();}}}
canvas.onpointerdown=e=>{if(recognizing)return;drag=point(e);canvas.setPointerCapture(e.pointerId);};canvas.onpointermove=e=>{if(!drag)return;let p=point(e);rect=[Math.min(drag[0],p[0]),Math.min(drag[1],p[1]),Math.abs(p[0]-drag[0]),Math.abs(p[1]-drag[1])];drawCalibration();};canvas.onpointerup=()=>drag=null;canvas.onpointercancel=()=>drag=null;
$('recognize').onclick=async()=>{if(isRecording()||busy||recognizing||!image||!rect)return say('Выбери остановленную запись и выдели доску');if(!$('captureDone').checked)return say('Подтверди завершение партии');if(Math.min(rect[2],rect[3])<80||Math.abs(rect[2]/rect[3]-1)>.12)return say('Выдели всю квадратную доску точнее');review.suspend();recognizing=true;refresh();const area=rect.slice(), startIdx=+$('frameSlider').value,w=image.width,h=image.height,order=squareOrder($('orientation').value==='black'),g=new Chess();const work=document.createElement('canvas');work.width=work.height=192;const ctx=work.getContext('2d',{willReadFrequently:true});function feat(im){if(im.width!==w||im.height!==h)throw Error('Размер экрана изменился');ctx.drawImage(im,...area,0,0,192,192);return features(ctx.getImageData(0,0,192,192));}try{const refs=templates(feat(image),symbols(g,order));let pending=null,streak=0,unmatched=0,stopped=false;for(let i=startIdx+1;i<frames.length;i++){const im=await loadImage(frames[i]),c=costs(feat(im),refs),result=chooseMove(g,order,c);if(result.move){if(pending===result.move)streak++;else{pending=result.move;streak=1;}if(streak>=2){g.move(pending);pending=null;streak=0;unmatched=0;}}else{pending=null;streak=0;if(result.stay>5)unmatched++;else unmatched=0;}if(unmatched>=8){stopped=true;break;}if(i%10===0)$('recognitionStatus').textContent=`Кадр ${i+1}/${frames.length} · ходов ${g.history().length}`;}g.setHeader('Result','*');$('recognizedPgn').value=g.pgn();$('recognitionStatus').textContent=`Распознано полуходов: ${g.history().length}. ${stopped?'Остановлено на неоднозначной позиции. ':''}Проверь полноту и порядок ходов по оригиналу.`;say('Распознавание завершено; нужна проверка');}catch(e){$('recognizedPgn').value=g.pgn();say('Распознавание прервано: '+e.message);}finally{recognizing=false;refresh();}};
$('useRecognized').onclick=()=>selectPgn($('recognizedPgn').value);$('licenses').onclick=e=>{e.preventDefault();$('licenseDialog').showModal();};$('closeLicenses').onclick=()=>$('licenseDialog').close();refresh();

function configureGuest(){
    const available=!!native?.hasGuest?.();
    $('cloud').hidden=$('homeSettings').hidden=!available;
    $('location').querySelector('[value=home]').disabled=!available;
    $('location').value=available && localStorage.getItem('analysisLocation')==='home'?'home':'local';
    $('location').onchange=()=>{
        localStorage.setItem('analysisLocation',$('location').value);
        const remote=$('location').value==='home';
        $('privacy').hidden=!remote;
        if(remote && +$('depth').value>14) $('depth').value='14';
        for(const o of $('depth').options) if(+o.value>14) o.disabled=remote;
    };
    $('location').onchange();
}
$('openCloud').onclick=()=>tab('history');
$('refreshCloud').onclick=refreshCloud;
async function refreshCloud(){
    const out=$('cloudList'),status=$('cloudState');
    if ($('refreshCloud').disabled) return;
    $('refreshCloud').disabled=true;
    out.replaceChildren();
    status.textContent='Подключение…';
    try {
        const {items,active}=await homeRequest('list');
        status.textContent=items.length?'Сохранено отчётов · '+items.length:'На сервере пока нет отчётов.';
        if (active) {
            const state=await homeRequest('status',{id:active});
            if (state.report) status.textContent='Разбор завершён. Обнови список.';
            else {
                status.textContent=state.queue?'В очереди перед тобой · '+state.queue:'Сервер анализирует партию · '+state.done+' из '+state.total;
                out.append(button('Остановить расчёт',async()=>{
                    try {await homeRequest('cancel',{id:active});await refreshCloud()}
                    catch(e){status.textContent=e.message}
                }));
            }
        }
        for(const item of items) {
            const open=button(item.title,async()=>{
                open.disabled=true;
                try {
                    const {report}=await homeRequest('status',{id:item.id});
                    if (!$('history').hidden) await openSavedReport(report);
                } catch(e){status.textContent=e.message}
                finally {open.disabled=false}
            },'game');
            const date=document.createElement('small');
            date.textContent=new Date(item.created).toLocaleString('ru-RU');
            open.append(date);
            out.append(open,button('Удалить с сервера',async()=>{
                if(!confirm('Удалить этот отчёт с сервера?')) return;
                try {await homeRequest('delete',{id:item.id});await refreshCloud()}
                catch(e){status.textContent=e.message}
            }));
        }
    } catch(e){status.textContent=e.message}
    finally {$('refreshCloud').disabled=false}
}
configureGuest();
native?.appReady?.();
