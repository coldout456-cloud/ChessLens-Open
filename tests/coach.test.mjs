import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from 'chess.js';
import {compareLines} from '../app/src/main/assets/review.mjs';
function position() {
    const chess=new Chess();
    chess.move('f3');chess.move('e5');
    return {before:chess.fen(),color:'w',played:'g2g4',key:'blunder',
        bestEval:{best:'e2e4',pv:['e2e4','g8f6']},
        actualEval:{pv:['g2g4','d8h4']}};
}
test('coach cites the mate and alternative exactly as supplied',()=>{
    const result=compareLines(Chess,position()).join(' ');
    assert.match(result,/g4 Qh4#/);
    assert.match(result,/e4 Nf6/);
    assert.match(result,/мат/);
});
test('coach ignores mismatched, illegal and missing engine evidence',()=>{
    for(const pv of [['e2e4','g8f6'],['g2g4','d8d1'],[]])
        assert.deepEqual(compareLines(Chess,{...position(),actualEval:{pv}}),[]);
});
test('material balance includes recaptures and is relative to the moving player',()=>{
    const c=new Chess();c.move('e4');
    const row={before:c.fen(),color:'b',played:'d7d5',key:'mistake',actualEval:{pv:['d7d5','e4d5','d8d5']},
        bestEval:{best:'e7e5',pv:['e7e5','g1f3','b8c6']}};
    assert.match(compareLines(Chess,row)[0],/материал.*равн/);
    row.actualEval.pv.pop();
    assert.match(compareLines(Chess,row)[0],/−1/);
});
