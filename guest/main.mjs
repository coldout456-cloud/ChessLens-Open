import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Chess} from '../app/src/main/assets/vendor/chess.mjs';
import {buildReport} from '../app/src/main/assets/engine.mjs';
import {nativeEngine} from './native.mjs';
import {Jobs} from './policy.mjs';

const book=JSON.parse(readFileSync('app/src/main/assets/vendor/openings.json'));
const jobs=new Jobs(), cache=new Map(), buckets=new Map();
const salt=randomBytes(32);
const hash=value=>createHash('sha256').update(value).digest('hex');
let running=false;
function allow(key,limit,ms){
    let bucket=buckets.get(key);
    if (!bucket || bucket.end<Date.now()) {
        if(buckets.size>5000) return false;
        bucket={count:0,end:Date.now()+ms};
        buckets.set(key,bucket);
    }
    return ++bucket.count<=limit;
}
function cleanup(){
    for(const [k,v] of buckets) if(v.end<Date.now()) buckets.delete(k);
    for(const [k,v] of cache) if(v.created<Date.now()-3600000) cache.delete(k);
}
setInterval(cleanup,60000).unref();
async function drain(){
    if (running) return;
    running=true;
    while(jobs.items.length) {
        const job=jobs.items[0];
        let timer;
        const entry={owner:job.owner,id:job.id};
        try {
            job.engine=nativeEngine();
            timer=setTimeout(()=>job.engine.close(),150000);
            await job.engine.init();
            entry.report=await buildReport(Chess,job.game,job.engine,job.depth,book,n=>job.done=n);
        } catch {entry.failed=true}
        finally {
            clearTimeout(timer);
            job.engine?.close();
            if(!job.cancelled){
                jobs.items.shift();
                if(cache.size>=100) cache.delete(cache.keys().next().value);
                cache.set(job.id,{...entry,created:Date.now()});
            }
        }
    }
    running=false;
}
const server=createServer({requestTimeout:12000,headersTimeout:8000},async(req,res)=>{
    const send=(status,body={})=>{
        res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify(body));
    };
    try {
        if(req.method!=='POST'||req.headers.origin||req.headers['content-type']!=='application/json') return send(400);
        const token=req.headers.authorization;
        if(!/^Bearer [0-9a-f]{64}$/.test(token)) return send(401);
        const owner=hash(token);
        // Only the trusted reverse proxy can reach this port and it replaces X-Client-IP.
        const ip=hash(Buffer.concat([salt,Buffer.from(req.headers['x-client-ip']||req.socket.remoteAddress)]));
        if(!allow(ip,300,60000)) return send(429);
        const size=Number(req.headers['content-length']);
        if(!Number.isInteger(size)||size>4096||size<2) return send(413);
        const parts=[];
        for await(const part of req) parts.push(part);
        const body=JSON.parse(Buffer.concat(parts));
        if(req.url==='/start') {
            if(!allow('start'+ip,20,3600000)||!allow('start'+owner,8,3600000)) return send(429);
            const job=jobs.add(owner,body);
            if(!job) return send(409);
            void drain();
            return send(200,{id:job.id});
        }
        if(req.url==='/list'){
            const items=[...cache.values()].filter(e=>e.owner===owner&&e.report).reverse()
                .map(e=>({id:e.id,title:e.report.rows.length+' полуходов · '+e.report.headers.Result,created:e.created}));
            return send(200,{items,active:jobs.items.find(j=>j.owner===owner)?.id});
        }
        const {id}=body,job=jobs.find(owner,id),entry=cache.get(id);
        if(req.url==='/cancel'&&jobs.cancel(owner,id)) return send(200);
        if(req.url==='/status'&&job) return send(200,{done:job.done,total:job.game.moves.length,queue:jobs.items.indexOf(job)});
        if(!entry||entry.owner!==owner) return send(404);
        if(req.url==='/delete'){cache.delete(id);return send(200)}
        if(req.url==='/status') return entry.failed?send(503):send(200,{report:entry.report});
        send(404);
    } catch {send(400)}
});
server.maxConnections=64;
server.listen(8080,'0.0.0.0');
