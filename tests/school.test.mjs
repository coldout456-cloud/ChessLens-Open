import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from 'chess.js';
import {courses} from '../app/src/main/assets/courses.mjs';
import {describe,legal,resolveLine} from '../app/src/main/assets/lesson-model.mjs';
test('every course includes multiple choices, tactics and legal lines',()=>{
 assert.ok(courses.length===19);
 assert.equal(courses.flatMap(c=>c.lines).length,59);
 for(const c of courses){
  assert.ok(c.lines.length>=3,c.name);
  for(const [title,line,note] of c.lines){
   assert.ok(note.length>30,title);
   const moves=resolveLine(line);
   assert.equal(moves.map(m=>m.san).join(' '),line,c.name);
  }
 }
});
test('all replies remain playable outside of theory, explanations use piece attacks',()=>{
 const c=new Chess();
 assert.equal(legal(c,{}).length,20);
 for(const move of ['e4','e5','Nf3','Nc6','Bc4']) c.move(move);
 assert.match(describe(c.history({verbose:true}).at(-1)),/f7/);
 assert.equal(legal(c,{}).length,c.moves().length);
});
