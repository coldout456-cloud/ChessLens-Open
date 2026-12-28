import test from 'node:test';
import assert from 'node:assert/strict';
import {guestGame,Jobs} from '../guest/policy.mjs';
const request={moves:['f2f3','e7e5','g2g4','d8h4'],result:'0-1',depth:10};
test('guest analysis validates moves and reconstructs a nameless PGN',()=>{
 const g=guestGame({...request,pgn:'[White "Sensitive"]',name:'Sensitive'});
 assert.equal(g.moves.length,4);
 assert.ok(!g.pgn.includes('Sensitive'));
 for(const invalid of [{depth:22},{moves:['e2e8']},{moves:['e2e4q']},{result:'*'},{result:'1-0'},{moves:Array(251).fill('e2e4')}])
   assert.throws(()=>guestGame({...request,...invalid}));
});
test('job ids, status and cancellation are isolated by installation',()=>{
 const jobs=new Jobs();
 const a=jobs.add('one',request), b=jobs.add('two',request);
 assert.notEqual(a.id,b.id);
 assert.equal(jobs.find('one',b.id),undefined);
 assert.equal(jobs.cancel('two',a.id),false);
 assert.equal(jobs.add('one',request),a);
 assert.equal(jobs.cancel('one',a.id),true);
 assert.equal(jobs.find('two',b.id),b);
});
