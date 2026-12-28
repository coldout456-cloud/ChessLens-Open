import test from 'node:test';
import assert from 'node:assert/strict';
import {uci} from '../app/src/main/assets/core.mjs';
import {puzzleTask,dailyPuzzle,dayKey,eligiblePuzzles,pickPuzzle,positionAt,PUZZLES,PuzzleAttempt,
    ratingFor,RushRound,Tactics} from '../app/src/main/assets/tactics.mjs';

const fromUci=token=>({from:token.slice(0,2),to:token.slice(2,4),promotion:token[4]});

function findWrong(attempt) {
    return attempt.chess.moves({verbose:true}).find(move=>uci(move)!==attempt.expected&&!move.san.endsWith('#'));
}

function solve(attempt) {
    while (!attempt.finished) {
        const result=attempt.play(fromUci(attempt.expected));
        assert.ok(result==='right'||result==='solved');
    }
}

test('bundled puzzles have unique positions and complete legal solutions for both colors',()=>{
    assert.ok(PUZZLES.length>=500);
    const ids=new Set(), positions=new Set(), sides=new Set(), promotions=new Set();
    for (const puzzle of PUZZLES) {
        const start=positionAt(puzzle);
        const end=positionAt(puzzle,puzzle.line.length-1);
        assert.equal(puzzle.line.length%2,0,puzzle.id);
        assert.notEqual(start.chess.turn(),start.move.color,puzzle.id);
        assert.equal(end.move.color,start.chess.turn(),puzzle.id);
        if (puzzle.tags.includes('mate')) assert.equal(end.chess.isCheckmate(),true,puzzle.id);
        assert.match(puzzle.source,/^https:\/\/lichess\.org\//);
        assert.ok(!ids.has(puzzle.id),puzzle.id);
        const fen=start.chess.fen().split(' ').slice(0,4).join(' ');
        assert.ok(!positions.has(fen),puzzle.id);
        ids.add(puzzle.id);
        positions.add(fen);
        sides.add(start.chess.turn());
        for (const move of end.moves) if (move.promotion) promotions.add(move.promotion);
    }
    assert.deepEqual([...sides].sort(),['b','w']);
    assert.ok(promotions.has('q'));
    assert.ok([...promotions].some(piece=>piece!=='q'));
});

test('theme and difficulty filters intersect while adaptive picks avoid chosen IDs',()=>{
    const ranges={easy:[0,1199],medium:[1200,1699],hard:[1700,3000]};
    for (const theme of ['fork','pin','promotion','defensiveMove','mateIn1','endgame']) {
        for (const [level,[low,high]] of Object.entries(ranges)) {
            const pool=eligiblePuzzles(theme,level);
            assert.ok(pool.length>=10);
            assert.ok(pool.every(item=>item.tags.includes(theme)&&item.rating>=low&&item.rating<=high));
        }
    }
    const pool=eligiblePuzzles('all','adaptive');
    const seen=new Set();
    for (let i=0;i<20;i++) {
        const item=pickPuzzle(pool,1450,seen,()=>0);
        assert.ok(!seen.has(item.id));
        assert.ok(Math.abs(item.rating-1450)<100);
        seen.add(item.id);
    }
    assert.equal(pickPuzzle(pool,1000,new Set(pool.map(p=>p.id))),null);
});

test('daily selection uses the local calendar and does not repeat on nearby dates',()=>{
    const makeDay=(day,hour=12)=>new Date(2026,11,day,hour);
    assert.equal(dayKey(makeDay(5,0)),'2026-12-05');
    assert.equal(dailyPuzzle(dayKey(makeDay(5,0))).id,dailyPuzzle(dayKey(makeDay(5,23))).id);
    const fortnight=Array.from({length:14},(_,i)=>dailyPuzzle(dayKey(makeDay(i+1))).id);
    assert.equal(new Set(fortnight).size,fortnight.length);
});

test('wrong legal moves leave the position intact and do not stop retries',()=>{
    const puzzle=PUZZLES.find(item=>item.line.length>=4&&findWrong(new PuzzleAttempt(item)));
    const attempt=new PuzzleAttempt(puzzle);
    const wrong=findWrong(attempt), before=attempt.chess.fen();
    assert.equal(attempt.play(wrong),'wrong');
    assert.equal(attempt.chess.fen(),before);
    assert.equal(attempt.wrongToken,uci(wrong));
    assert.equal(attempt.finished,null);
    assert.equal(attempt.play({from:'a1',to:'a1'}),'ignored');

    assert.equal(attempt.play(fromUci(attempt.expected)),'right');
    assert.equal(attempt.chess.turn(),attempt.color);
    assert.equal(attempt.wrongToken,null);
    assert.equal(attempt.last.color,attempt.color==='w'?'b':'w');
    const resumed=new PuzzleAttempt(puzzle,attempt.snapshot());
    assert.equal(resumed.chess.fen(),attempt.chess.fen());
    assert.equal(resumed.wrong,true);
    solve(resumed);
    assert.equal(resumed.finished,'solved');
});

test('hints, reveals and alternative immediate mates survive a daily snapshot',()=>{
    const puzzle=PUZZLES.find(item=>item.line.length===2);
    const attempt=new PuzzleAttempt(puzzle);
    attempt.hint();
    assert.equal(attempt.hintToken,attempt.expected);
    assert.equal(attempt.assisted,true);
    const restoredHint=new PuzzleAttempt(puzzle,attempt.snapshot());
    assert.equal(restoredHint.assisted,true);
    assert.equal(restoredHint.finished,null);
    assert.equal(restoredHint.chess.fen(),attempt.chess.fen());
    attempt.reveal();
    const revealed=new PuzzleAttempt(puzzle,attempt.snapshot());
    assert.equal(revealed.finished,'revealed');
    assert.equal(revealed.play(fromUci(revealed.expected)),'ignored');

    for (const item of PUZZLES) {
        const playable=new PuzzleAttempt(item);
        const mate=playable.chess.moves({verbose:true}).find(move=>move.san.endsWith('#')&&uci(move)!==playable.expected);
        if (!mate) continue;
        assert.equal(playable.play(mate),'solved');
        const restored=new PuzzleAttempt(item,playable.snapshot());
        assert.equal(restored.chess.fen(),playable.chess.fen());
        assert.equal(restored.last.san,mate.san);
        return;
    }
    assert.fail('Expected a bundled puzzle with an alternative mate');
});

test('ratings change once and daily first-try results cannot count twice',()=>{
    assert.ok(ratingFor(1250,1600,true)>ratingFor(1250,1000,true));
    assert.ok(ratingFor(1250,1600,false)>ratingFor(1250,1000,false));
    assert.equal(ratingFor(400,2000,false),400);
    assert.equal(ratingFor(3000,600,true),3000);

    const instance=Object.create(Tactics.prototype);
    instance.mode='train';
    instance.progress={rating:1250,attempted:0,solved:0,clean:0,theme:'all',difficulty:'adaptive',daily:{}};
    instance.save=()=>{};
    const puzzle=PUZZLES.find(item=>findWrong(new PuzzleAttempt(item)));
    const attempt=new PuzzleAttempt(puzzle);
    assert.equal(attempt.play(findWrong(attempt)),'wrong');
    instance.recordStandard(attempt);
    const reduced=instance.progress.rating;
    assert.ok(reduced<1250);
    solve(attempt);
    instance.recordStandard(attempt);
    assert.equal(instance.progress.rating,reduced);
    assert.deepEqual([instance.progress.attempted,instance.progress.solved,instance.progress.clean],[1,1,0]);

    instance.mode='daily';
    instance.day='2026-12-05';
    const daily=new PuzzleAttempt(dailyPuzzle(instance.day));
    solve(daily);
    instance.recordStandard(daily);
    const reopened=new PuzzleAttempt(daily.puzzle,instance.progress.daily[instance.day]);
    instance.recordStandard(reopened);
    assert.deepEqual([instance.progress.attempted,instance.progress.solved,instance.progress.clean],[2,2,1]);
});

test('three distinct failures end survival and subsequent moves do not change the result',()=>{
    const pool=PUZZLES.slice(0,20).filter(item=>findWrong(new PuzzleAttempt(item)));
    const round=new RushRound('survival',pool,()=>0);
    assert.equal(round.remaining,null);
    round.tick(100,true);
    round.tick(86400100,true);
    for (let i=0;i<3;i++) {
        const wrong=findWrong(round.attempt);
        assert.equal(round.play(wrong),'wrong');
        assert.equal(round.failed.length,i+1);
        assert.equal(round.reason,i<2?null:'mistakes');
    }
    assert.equal(new Set(round.failed.map(puzzle=>puzzle.id)).size,3);
    assert.equal(round.play(findWrong(round.attempt)),'ignored');
});

test('a rush never repeats puzzles and advances the score only on full solutions',()=>{
    const deck=PUZZLES.filter(item=>item.line.length>=4).slice(0,4);
    const round=new RushRound('3',deck,()=>0);
    round.tick(100,true);
    for (let i=0;i<4;i++) {
        const attempt=round.attempt;
        assert.equal(round.play(fromUci(attempt.expected)),'right');
        assert.equal(round.solved,i);
        assert.equal(round.attempt,attempt);
        while (!attempt.finished) round.play(fromUci(attempt.expected));
        assert.equal(round.solved,i+1);
    }
    assert.equal(round.seen.size,4);
    assert.equal(round.reason,'deck');
});

test('rush clocks count active screen time only and stop exactly at the limit',()=>{
    for (const [kind,limit] of [['3',180000],['5',300000]]) {
        const round=new RushRound(kind);
        assert.equal(round.remaining,limit);
        round.tick(10,true);
        round.tick(1010,false);
        assert.equal(round.remaining,limit-1000);
        assert.equal(round.play(fromUci(round.attempt.expected)),'ignored');
        round.tick(100000,true);
        assert.equal(round.remaining,limit-1000);
        round.tick(120000,true);
        assert.equal(round.remaining,limit-21000);
        const expiry=120000+round.remaining;
        round.tick(expiry,true);
        assert.equal(round.reason,'time');
        assert.equal(round.remaining,0);
        assert.equal(round.active,false);
        round.tick(expiry+5000,true);
        assert.equal(round.active,false);
    }
});

test('each puzzle states its objective and counts only player moves',()=>{
    for (const puzzle of PUZZLES) {
        const a=new PuzzleAttempt(puzzle);
        const total=puzzle.line.length/2;
        for (let n=1;n<=total;n++) {
            const text=puzzleTask(a);
            assert.ok(text.includes('Ход '+(a.color==='w'?'белых':'чёрных')));
            assert.ok(text.includes(n+' из '+total));
            if(puzzle.tags.includes('mate')) assert.match(text,/мат/);
            assert.ok(!text.includes(a.expected));
            a.play(fromUci(a.expected));
        }
        assert.equal(puzzleTask(a),'');
    }
});

test('alternate line changes reply and survives daily resume without modifying the pool',async()=>{
    const {checkLine}=await import('../app/src/main/assets/tactics.mjs');
    const p={id:'a',tags:['advantage'],fen:'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',line:['e2e4','e7e5','g1f3','b8c6']};
    const a=new PuzzleAttempt(p);
    const alt={kind:'cp',value:95,pv:['c7c5','g1f3','d7d6']};
    const engine={evaluate:async()=>[{kind:'cp',value:110,pv:['e7e5']},alt]};
    const line=await checkLine(engine,a,'c7c5');
    a.useLine(line);
    assert.equal(a.play('c7c5'),'right');
    assert.equal(a.last.san,'Nf3');
    const restored=new PuzzleAttempt(p,a.snapshot());
    assert.equal(restored.expected,'d7d6');
    assert.equal(restored.play('d7d6'),'solved');
    assert.equal(p.line[1],'e7e5');
    alt.value=5;
    const feedback={};
    assert.equal(await checkLine(engine,new PuzzleAttempt(p),'c7c5',feedback),null);
    assert.match(feedback.message,/c5.*Nf3/);
    p.tags=['mate'];
    assert.equal(await checkLine(engine,new PuzzleAttempt(p),'c7c5'),null);
});
