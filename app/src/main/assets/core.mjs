export function winChance(cp){return 1/(1+Math.exp(-0.00368208*Math.max(-2000,Math.min(2000,cp))));}
export function scoreCp(score){return score.kind==='mate'?(score.value>0?10000:score.value<0?-10000:-10000):score.value;}
export function classify(best,actual,isBest=false){const loss=Math.max(0,winChance(best)-winChance(actual))*100;let label=loss<1?'Отличный':loss<3?'Хороший':loss<8?'Неточность':loss<18?'Ошибка':'Грубая ошибка';if(isBest)label='Лучший';return {loss,label,accuracy:Math.max(0,Math.min(100,103.1668*Math.exp(-0.04354*loss)-3.1669))};}
export function uci(m){return m.from+m.to+(m.promotion||'');}
export function parseInfo(line){
    if(!line.startsWith('info ') || /\b(?:lowerbound|upperbound)\b/.test(line)) return null;
    const score=line.match(/\bscore (cp|mate) (-?\d+)/), depth=line.match(/\bdepth (\d+)/);
    if(!score || !depth) return null;
    const pv=line.match(/\bpv (.+)$/), rank=line.match(/\bmultipv (\d+)/);
    return {kind:score[1],value:+score[2],depth:+depth[1],pv:pv?pv[1].trim().split(/\s+/):[],
        ...(rank && {rank:+rank[1]})};
}
export function squareOrder(flipped=false){return Array.from({length:64},(_,i)=>'abcdefgh'[flipped?7-i%8:i%8]+(flipped?1+Math.floor(i/8):8-Math.floor(i/8)));}
export function symbols(chess,order){return order.map(s=>{const p=chess.get(s);return p?p.color+p.type:'--';});}
export function distance(a,b){let sum=0;for(let i=0;i<a.length;i++){const d=a[i]-b[i];sum+=d*d;}return Math.sqrt(sum/a.length);}
// Background-subtracted RGB descriptors; the surrounding corners estimate the current tile color.
export function features(image){const {data,width,height}=image, result=[];const pixel=(x,y)=>{const j=(Math.max(0,Math.min(height-1,y|0))*width+Math.max(0,Math.min(width-1,x|0)))*4;return [data[j],data[j+1],data[j+2]];};for(let k=0;k<64;k++){const x=k%8*width/8,y=Math.floor(k/8)*height/8,w=width/8,h=height/8;const corners=[[.10,.10],[.90,.10],[.10,.90],[.90,.90]].map(([a,b])=>pixel(x+a*w,y+b*h));const bg=[0,1,2].map(c=>{const v=corners.map(p=>p[c]).sort((a,b)=>a-b);return (v[1]+v[2])/2;});const f=[];for(let j=0;j<12;j++)for(let i=0;i<12;i++){const p=pixel(x+(.10+(i+.5)*.8/12)*w,y+(.10+(j+.5)*.8/12)*h);for(let c=0;c<3;c++)f.push(p[c]-bg[c]);}result.push(f);}return result;}
export function templates(frame,symbols){const map={};symbols.forEach((s,i)=>(map[s]??=[]).push(frame[i]));return map;}
export function costs(frame,map){return frame.map(f=>Object.fromEntries(Object.entries(map).map(([s,refs])=>[s,Math.min(...refs.map(r=>distance(f,r)))])));}
export function boardCost(cost,board){return board.reduce((sum,s,i)=>sum+(cost[i][s]??1000),0)/64;}
export function chooseMove(chess,order,cost){const stay=boardCost(cost,symbols(chess,order));const ranked=[];for(const m of chess.moves({verbose:true})){chess.move(uci(m));const v=boardCost(cost,symbols(chess,order));chess.undo();ranked.push({move:uci(m),cost:v});}ranked.sort((a,b)=>a.cost-b.cost);const best=ranked[0];if(!best)return {move:null,stay};const gain=stay-best.cost,margin=Math.min(stay,ranked[1]?.cost??Infinity)-best.cost;return {move:gain>=0.65&&margin>=0.20&&best.cost<20?best.move:null,stay,best:best.cost,gain,margin};}
