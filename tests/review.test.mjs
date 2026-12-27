import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from 'chess.js';
import {parseInfo} from '../app/src/main/assets/core.mjs';
import * as review from '../app/src/main/assets/review.mjs';

const game = new Chess();
game.loadPgn('1. f3 e5 2. g4 Qh4# 0-1');
const moves = game.history({verbose:true});
const cp = value => ({kind:'cp',value});
const mate = value => ({kind:'mate',value});

test('scores always display from White’s perspective, including black checkmate', () => {
    assert.equal(review.whiteScore(cp(40), 'b').value, -40);
    assert.equal(review.formatScore(review.whiteScore(mate(0), 'w')), '−M');
    assert.equal(review.formatScore(review.whiteScore(mate(0), 'b')), '+M');
});

test('Stockfish MultiPV ranks are parsed separately from single-line output', () => {
    assert.equal(parseInfo('info depth 12 multipv 2 score mate -3 pv a2a4').rank, 2);
    assert.equal(parseInfo('info depth 12 multipv 1 score cp 2 lowerbound pv a2a4'), null);
});

test('a missed forced mate is a retry opportunity; book moves preserve their label', () => {
    assert.equal(review.gradeMove({best:mate(3),actual:cp(18),same:false}).key, 'miss');
    assert.equal(review.gradeMove({best:cp(25),actual:cp(23),same:true,book:true}).key, 'book');
    assert.equal(review.gradeMove({best:cp(0),actual:cp(-350),same:false}).key, 'blunder');
    assert.equal(review.gradeMove({best:cp(0),actual:mate(-1),same:false,book:true}).key, 'blunder');
});

test('a legal variation supports mate, underpromotion, and rejects an invalid suffix', () => {
    assert.equal(review.playLine(Chess, moves[3].before, ['d8h4','a2a3']).length, 1);
    assert.equal(review.playLine(Chess, moves[3].before, ['d8h4'])[0].san, 'Qh4#');
    const [promotion] = review.playLine(Chess, '7k/P7/8/8/8/8/8/4K3 w - - 0 1', ['a7a8n']);
    assert.equal(promotion.promotion, 'n');
});

test('saved 0.1.1 reports recover position zero and the UCI line from raw engine results', () => {
    const rows = moves.map((m, i) => ({
        ...m, bestEval:{...cp(15+i),best:i===3?'d8h4':'a2a3',pv:i===3?['d8h4']:[]},
        actualEval:i===3?mate(1):cp(0), whiteCp:i===3?-10000:0
    }));
    const saved = review.restoreReport(Chess,{start:moves[0].before,rows});
    assert.equal(saved.positions.length, 5);
    assert.deepEqual(saved.positions[0], cp(15));
    assert.deepEqual(saved.rows[3].lines[0].pv, ['d8h4']);
    assert.equal(review.formatScore(saved.positions[4]), '−M');
});

test('phase summaries leave a side with no move unscored', () => {
    const [phase] = review.summaries([{color:'b',phase:'opening',accuracy:73,key:'mistake'}]);
    assert.deepEqual([phase.white,phase.black,phase.critical], [null,73,1]);
});

test('PGN clocks count the increment and preserve the original SAN game', () => {
    const chess = new Chess();
    chess.loadPgn('[TimeControl "180+2"]\n\n1. e4 {[%clk 0:02:58]} e5 {[%clk 0:02:59]} 2. Nf3 {[%clk 0:02:56.5]} *');
    assert.deepEqual(review.moveTimes(chess.getHeaders(),chess.history({verbose:true}),chess.getComments()),[4,3,3.5]);
});
