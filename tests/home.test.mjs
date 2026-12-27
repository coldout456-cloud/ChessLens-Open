import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from 'chess.js';
const chess=new Chess();
chess.move('e4');
const game={pgn:'1. e4 1-0',headers:{White:'Private',Result:'1-0'},moves:chess.history({verbose:true}),start:new Chess().fen(),comments:[]};
import {HomeAnalysis} from '../app/src/main/assets/home.mjs';
test('server review survives background polling and returns matching PGN',async()=>{
 const pgn='1. e4 1-0';
 const calls=[];
 const job=new HomeAnalysis(async (path,body)=>{
    calls.push(path);
    if (path==='start') {assert.deepEqual(body,{moves:['e2e4'],result:'1-0',depth:14});return {id:'id'}}
    return calls.length===2?{done:0,total:1}:{report:{rows:[{played:'e2e4'}]}};
 },1);
 assert.equal((await job.start(game,14,()=>{})).pgn,pgn);
 assert.deepEqual(calls,['start','status','status']);
 job.close();
 assert.equal(calls.length,3);
});
test('cancelling while start is pending cancels the returned server job',async()=>{
 const calls=[];
 const job=new HomeAnalysis(async (path,body)=>{calls.push(path);return {id:'id'}});
 const task=job.start(game,10,()=>{});
 job.close();
 await assert.rejects(task,/остановлен/);
 assert.deepEqual(calls,['start','cancel']);
});
