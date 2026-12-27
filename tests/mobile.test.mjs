import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from '../app/src/main/assets/vendor/chess.mjs';
import {completed,tip,continuations} from '../app/src/main/assets/mobile.mjs';
import {readFileSync} from 'node:fs';
test('archive excludes unfinished games and sorts by end time',()=>{
 const g={rules:'chess',pgn:'1. e4 1-0',end_time:1};
 assert.deepEqual(completed([g,{...g,end_time:4},{...g,pgn:'1. e4 *'},{...g,rules:'atomic'}]).map(x=>x.end_time),[4,1]);
});
test('coach identifies mate',()=>{
 const c=new Chess();for(const m of ['f3','e5','g4']) c.move(m);
 assert.match(tip(c.move('Qh4#')),/мат/i);
});
test('opening explorer finds named and playable replies',()=>{
 const book=JSON.parse(readFileSync('app/src/main/assets/vendor/openings.json'));
 const c=new Chess();c.move('e4');
 const options=continuations(c,book);
 assert.ok(options.some(x=>x.move.san==='c5' && x.name.includes('Sicilian')));
 assert.equal(c.history().length,1);
});
