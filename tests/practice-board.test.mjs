import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from 'chess.js';
import * as graphics from '../app/src/main/assets/review-graphics.mjs';
import {collectInsights,insightsPlayers} from '../app/src/main/assets/practice-insights.mjs';
const transitions=(...args)=>graphics.boardTransitions(...args);

test('only adjacent game positions animate, in either direction',()=>{
    const board=new Chess();
    const first=board.move('e4'), second=board.move('e5');
    assert.deepEqual(transitions(first.before,first.after,first),[['e2','e4']]);
    assert.deepEqual(transitions(first.after,first.before,first),[['e4','e2']]);
    assert.deepEqual(transitions(first.before,second.after,second),[]);
    assert.deepEqual(transitions(first.after,first.after,first),[]);
});

test('castling moves king and rook; reversing restores both',()=>{
    const board=new Chess('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1');
    const move=board.move('O-O-O');
    assert.deepEqual(transitions(move.before,move.after,move),[['e8','c8'],['a8','d8']]);
    assert.deepEqual(transitions(move.after,move.before,move),[['c8','e8'],['d8','a8']]);
});

test('local insights select the named player and perspective across reports',()=>{
    const reports=[
        {date:3,headers:{White:'Alex',Black:'Bob',Result:'1-0'},rows:[
            {color:'w',accuracy:90,phase:'opening',key:'brilliant'},
            {color:'b',accuracy:0,phase:'opening',key:'blunder'}]},
        {date:2,headers:{White:'Carol',Black:'alex',Result:'1-0'},rows:[
            {color:'w',accuracy:20,phase:'end'},
            {color:'b',accuracy:50,phase:'end',key:'mistake'}]},
        {date:1,headers:{White:'Bob',Black:'Carol',Result:'1/2-1/2'},rows:[{color:'b',accuracy:100}]}
    ];
    assert.deepEqual(insightsPlayers(reports),['Alex','Bob','Carol']);
    const stats=collectInsights(reports,'alEX');
    assert.deepEqual(stats.games.map(game=>game.opponent),['Carol','Bob']);
    assert.deepEqual(stats.outcomes,{win:1,loss:1,draw:0,unknown:0});
    assert.equal(stats.accuracy,70);
    assert.equal(stats.critical,1);
    assert.deepEqual(stats.stages.map(stage=>stage.accuracy),[90,50]);
    assert.equal(stats.highlights[0].ply,1);
    assert.equal(collectInsights(reports,'Other').accuracy,null);
});

test('insights include wins and losses even if a player did not move, and restore legacy opening scores',()=>{
    const board=new Chess(), move=board.move('e4');
    const score={kind:'cp',value:22,best:'e2e4',pv:['e2e4']};
    const report={start:move.before,headers:{White:'Alex',Black:'Bob',Result:'1-0'},rows:[
        {...move,label:'Лучший',accuracy:100,bestEval:score,actualEval:score}
    ]};
    assert.equal(collectInsights([report],'Bob').outcomes.loss,1);
    assert.equal(collectInsights([report],'Bob').games[0].accuracy,null);
    assert.equal(collectInsights([report],'Alex').stages[0].key,'opening');
});
