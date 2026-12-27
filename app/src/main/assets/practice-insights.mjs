import {Chess} from './vendor/chess.mjs';
import {critical,meanAccuracy,moveLabel,phases,restoreReport} from './review.mjs';

const fold=name=>String(name||'').trim().toLowerCase();
const knownName=name=>name && !['?','-','*'].includes(name);
const gradeFlag=row=>critical.has(row.key) || ['Ошибка','Грубая ошибка','Упущенная возможность'].includes(row.label);
const resultName={win:'Победа',draw:'Ничья',loss:'Поражение',unknown:'Без результата'};

function playedOn(report) {
    const date=report.headers?.UTCDate || report.headers?.Date;
    const timestamp=/^\d{4}\.\d{2}\.\d{2}$/.test(date) ? Date.parse(date.replaceAll('.','-')+'T00:00:00') : NaN;
    return Number.isFinite(timestamp)?timestamp:Number(report.date)||0;
}

function reportRows(report) {
    if (report.positions || report.rows.some(row=>row.phase)) return report.rows;
    if (!report.rows.every(row=>row.before && row.after && row.bestEval && row.actualEval)) return report.rows;
    try {return restoreReport(Chess,report).rows;}
    catch {return report.rows;}
}

export function insightsPlayers(reports) {
    const names=new Map();
    for (const {headers} of reports) {
        for (const raw of [headers?.White,headers?.Black]) {
            const name=String(raw||'').trim();
            if (knownName(name) && !names.has(fold(name))) names.set(fold(name),name);
        }
    }
    return [...names.values()].sort((a,b)=>a.localeCompare(b,'ru'));
}

export function collectInsights(reports,player) {
    const key=fold(player);
    const games=[], highlights=[], rows=[];
    const outcomes={win:0,loss:0,draw:0,unknown:0};
    for (const report of reports) {
        if (!key || !report.headers || !report.rows?.length) continue;
        const white=fold(report.headers.White)===key, black=fold(report.headers.Black)===key;
        if (white===black) continue;
        const color=white?'w':'b', plies=reportRows(report), moves=plies.filter(row=>row.color===color);
        const accuracy=meanAccuracy(moves,color);
        const result=report.headers.Result;
        const outcome=result==='1/2-1/2'?'draw':result==='1-0'||result==='0-1'?
            ((white&&result==='1-0')||(black&&result==='0-1')?'win':'loss'):'unknown';
        outcomes[outcome]++;
        const game={report,accuracy,outcome,opponent:(white?report.headers.Black:report.headers.White)||'Соперник',date:playedOn(report)};
        games.push(game);
        rows.push(...moves);
        for (const [i,row] of plies.entries()) {
            if (row.color!==color || !['brilliant','great'].includes(row.key)) continue;
            highlights.push({game,ply:i+1,row});
        }
    }
    games.sort((a,b)=>a.date-b.date);
    highlights.sort((a,b)=>b.game.date-a.game.date || (a.row.key===b.row.key ? a.ply-b.ply : a.row.key==='brilliant'?-1:1));
    const scores=rows.filter(row=>Number.isFinite(row.accuracy));
    const accuracy=scores.length?scores.reduce((sum,row)=>sum+row.accuracy,0)/scores.length:null;
    return {
        games,highlights,outcomes,accuracy,critical:rows.filter(gradeFlag).length,
        stages:Object.entries(phases).flatMap(([key,label])=>{
            const moves=scores.filter(row=>row.phase===key);
            return moves.length?[{label,key,count:moves.length,
                accuracy:moves.reduce((sum,row)=>sum+row.accuracy,0)/moves.length,
                errors:moves.filter(gradeFlag).length}]:[];
        })
    };
}

const pct=value=>value===null?'—':value.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%';
function node(tag,text,className) {
    const item=document.createElement(tag);
    if (text) item.textContent=text;
    if (className) item.className=className;
    return item;
}
function button(text,run,className) {
    const item=node('button',text,className);
    item.type='button';
    item.onclick=run;
    return item;
}
function summaryCard(label,value) {
    const card=node('div',null,'practice-stat');
    card.append(node('span',label),node('strong',value));
    return card;
}

function drawTrend(canvas,games) {
    const width=640,height=150,ctx=canvas.getContext('2d');
    canvas.width=width;
    canvas.height=height;
    const padding=13, x=i=>padding+(width-2*padding)*i/(games.length-1);
    const y=accuracy=>height-padding-(height-2*padding)*accuracy/100;
    ctx.strokeStyle='#5e6a56';
    ctx.lineWidth=1;
    for (const level of [0,50,100]) {
        ctx.beginPath();ctx.moveTo(padding,y(level));ctx.lineTo(width-padding,y(level));ctx.stroke();
    }
    ctx.strokeStyle='#efc281';
    ctx.lineWidth=3;
    ctx.beginPath();
    games.forEach((game,i)=>i?ctx.lineTo(x(i),y(game.accuracy)):ctx.moveTo(x(i),y(game.accuracy)));
    ctx.stroke();
    ctx.fillStyle='#ffe1a6';
    games.forEach((game,i)=>{ctx.beginPath();ctx.arc(x(i),y(game.accuracy),4,0,Math.PI*2);ctx.fill();});
}

export class PracticeInsights {
    constructor({host,history,username,onOpen}) {
        Object.assign(this,{host,history,username,onOpen,player:''});
    }

    setActive(active) {
        if (active) this.render();
    }

    render() {
        const reports=this.history(), players=insightsPlayers(reports);
        const title=node('h2','Статистика партий');
        this.host.replaceChildren(title);
        if (!players.length) {
            this.host.append(node('p','Сохрани разбор своих партий, чтобы увидеть статистику.','practice-empty'));
            return;
        }
        if (!players.includes(this.player)) this.player=players.find(name=>fold(name)===fold(this.username()))||players[0];
        const label=node('label','Игрок','practice-setting'), select=node('select');
        for (const name of players) {
            const option=node('option',name);
            option.value=name;
            select.append(option);
        }
        select.value=this.player;
        select.onchange=()=>{this.player=select.value;this.render();this.host.querySelector('select')?.focus();};
        label.append(select);
        this.host.append(label,node('p','Статистика по сохранённым разборам ChessLens.','muted'));
        const summary=collectInsights(reports,this.player), grid=node('div',null,'practice-stats-grid');
        grid.append(summaryCard('Партии',String(summary.games.length)),summaryCard('Точность',pct(summary.accuracy)),
            summaryCard('Ошибки и промахи',String(summary.critical)));
        this.host.append(grid);
        const {win,draw,loss}=summary.outcomes;
        this.host.append(node('p',`Победы ${win} · Ничьи ${draw} · Поражения ${loss}`,'practice-record'));
        const games=summary.games.slice(-12), scored=summary.games.filter(game=>game.accuracy!==null).slice(-12);
        if (scored.length>1) {
            const chart=node('section',null,'practice-panel insights-block'), canvas=node('canvas',null,'practice-trend');
            canvas.setAttribute('role','img');
            canvas.setAttribute('aria-label','Точность в последних партиях: '+scored.map(game=>pct(game.accuracy)).join(', '));
            chart.append(node('h3','Динамика точности'),canvas);
            this.host.append(chart);
            drawTrend(canvas,scored);
        }
        if (summary.stages.length) {
            const stages=node('section',null,'practice-panel insights-block');
            stages.append(node('h3','По стадиям партии'));
            for (const stage of summary.stages) {
                const row=node('div',null,'insight-phase'), meter=node('meter');
                meter.min=0;meter.max=100;meter.value=stage.accuracy;
                meter.setAttribute('aria-label',stage.label+' · точность');
                row.append(node('span',stage.label),meter,node('strong',pct(stage.accuracy)),
                    node('small',`${stage.count} ходов · ошибок: ${stage.errors}`,'muted'));
                stages.append(row);
            }
            this.host.append(stages);
        }
        const entries=node('section',null,'practice-panel insights-block');
        entries.append(node('h3','Последние партии'));
        for (const game of games.slice().reverse()) {
            const context=game.date?' · '+new Date(game.date).toLocaleDateString('ru-RU'):'';
            const link=button('',()=>this.onOpen(game.report,0),'insight-link');
            link.append(node('strong',game.opponent),node('span',resultName[game.outcome]+context),node('strong',pct(game.accuracy)));
            entries.append(link);
        }
        if (!games.length) entries.append(node('p','За этого игрока ещё нет сохранённых партий.','muted'));
        this.host.append(entries);
        if (summary.highlights.length) {
            const block=node('section',null,'practice-panel insights-block');
            block.append(node('h3','Сильные и блестящие ходы'));
            for (const {row,game,ply} of summary.highlights.slice(0,12)) {
                const link=button(moveLabel(row)+' · '+row.label,()=>this.onOpen(game.report,ply),'insight-link');
                block.append(link);
            }
            this.host.append(block);
        }
    }
}
