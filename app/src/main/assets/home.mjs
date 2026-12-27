import {uci} from './core.mjs';
import {moveTimes} from './review.mjs';
import {Chess} from './vendor/chess.mjs';
const pending=new Map();
let serial=0;
export function homeRequest(path,body={}) {
    return new Promise((resolve,reject)=>{
        if (!window.Android?.homeRequest) return reject(Error('Нужна версия ChessLens для Android'));
        const id=String(++serial);
        const timer=setTimeout(()=>{
            pending.delete(id);
            reject(Error('Нет ответа сервера. Проверь соединение и историю разборов.'));
        },35000);
        pending.set(id,(success,value)=>{
            clearTimeout(timer);
            pending.delete(id);
            if (!success) return reject(Error(value));
            try {resolve(JSON.parse(value))} catch {reject(Error('Неверный ответ сервера'))}
        });
        window.Android.homeRequest(id,path,JSON.stringify(body));
    });
}
export function homeReply(id,success,value) { pending.get(id)?.(success,value) }

export class HomeAnalysis {
    constructor(request=homeRequest,delay=1300) {
        this.request=request;
        this.delay=delay;
    }
    async start(game,depth,progress) {
        const result=game.headers.Result;
        if(game.start!==new Chess().fen() || !['1-0','0-1','1/2-1/2'].includes(result) || game.moves.length>250)
            throw Error('Для нестандартной позиции, длинной партии или PGN без результата выбери разбор на телефоне.');
        const moves=game.moves.map(uci);
        const {id}=await this.request('start',{moves,result,depth});
        this.id=id;
        if (this.closed) {
            await this.request('cancel',{id});
            throw Error('Анализ остановлен');
        }
        try {
            for (;;) {
                const state=await this.request('status',{id});
                if (this.closed) throw Error('Анализ остановлен');
                if (state.report) {
                    if (state.report.rows.length!==moves.length || state.report.rows.some((row,i)=>row.played!==moves[i])) throw Error('Сервер вернул другую партию');
                    const times=moveTimes(game.headers,game.moves,game.comments);
                    state.report.rows.forEach((row,i)=>row.time=times[i]);
                    return {...state.report,headers:game.headers,pgn:game.pgn};
                }
                progress(state.done,state.total,state.queue);
                await new Promise(resolve=>setTimeout(resolve,this.delay));
                if (this.closed) throw Error('Анализ остановлен');
            }
        } finally { this.id=null; }
    }
    close() {
        if (this.closed) return;
        this.closed=true;
        if (this.id) this.request('cancel',{id:this.id}).catch(()=>{});
    }
}
