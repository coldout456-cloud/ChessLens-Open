import {randomUUID} from 'node:crypto';
import {Chess} from '../app/src/main/assets/vendor/chess.mjs';

export function guestGame({moves,result,depth}) {
    if (![10,14].includes(depth) || !['1-0','0-1','1/2-1/2'].includes(result) ||
        !Array.isArray(moves) || !moves.length || moves.length>250) throw Error('Invalid game');
    const c=new Chess(), start=c.fen(), history=[];
    for(const token of moves) {
        if(typeof token!=='string'||!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(token)) throw Error('Invalid token');
        const move=c.move({from:token.slice(0,2),to:token.slice(2,4),promotion:token[4]});
        if (move.from+move.to+(move.promotion||"")!==token) throw Error("Invalid move notation");
        history.push(move);
    }
    if (c.isCheckmate() && result!==(c.turn()==='w'?'0-1':'1-0')) throw Error('Invalid mate result');
    c.setHeader('Result',result);
    return {start,pgn:c.pgn(),headers:c.getHeaders(),moves:history,comments:[]};
}

export class Jobs {
    items=[];
    find(owner,id) {return this.items.find(j=>j.owner===owner && j.id===id)}
    add(owner,body) {
        const key=JSON.stringify([body.moves,body.result,body.depth]);
        const old=this.items.find(j=>j.owner===owner && j.key===key);
        if (old) return old;
        if (this.items.length>=8 || this.items.some(j=>j.owner===owner)) return null;
        const game=guestGame(body);
        const job={id:randomUUID(),owner,game,key,depth:body.depth,done:0};
        this.items.push(job);
        return job;
    }
    cancel(owner,id) {
        const job=this.find(owner,id);
        if (!job) return false;
        job.cancelled=true;
        this.items.splice(this.items.indexOf(job),1);
        job.engine?.close();
        return true;
    }
}
