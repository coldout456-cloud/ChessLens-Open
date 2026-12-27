import assert from 'node:assert/strict';
import test from 'node:test';
import {drills, lessons} from '../app/src/main/assets/study-data.mjs';
import {Study, StudyPosition} from '../app/src/main/assets/study.mjs';

test('all study positions start on the expected side and every guided step is legal', () => {
    const items = [...lessons, ...drills];
    assert.equal(new Set(items.map(item => item.id)).size, items.length);

    for (const item of items) {
        const position = new StudyPosition(item);
        assert.equal(position.userTurn, true, item.title);
        assert.equal(position.chess.isGameOver(), false, item.title);
        for (const step of item.steps ?? []) {
            assert.equal(position.currentStep, step);
            assert.equal(position.playUser(step.move), true, item.title);
            if (step.reply) assert.equal(position.lastMove.lan, step.reply);
        }
        assert.equal(position.result?.success, item.steps ? true : undefined);
    }

    for (const id of ['back-rank', 'avoid-stalemate']) {
        const lesson = lessons.find(item => item.id === id);
        const position = new StudyPosition(lesson);
        position.playUser(lesson.steps[0].move);
        assert.equal(position.chess.isCheckmate(), true);
    }
});

test('a wrong legal move leaves the position and lesson step available for retry', () => {
    const item = lessons.find(lesson => lesson.id === 'knight-fork');
    const position = new StudyPosition(item);
    assert.equal(position.playUser('d5f6'), false);
    assert.equal(position.chess.fen(), item.fen);
    assert.equal(position.step, 0);
    assert.equal(position.wrong, true);

    assert.equal(position.playUser('d5e7'), true);
    assert.equal(position.step, 1);
    assert.equal(position.wrong, false);
    assert.deepEqual(position.chess.history(), ['Ne7+', 'Kf8']);
    assert.equal(position.playUser('e7c8'), true);
    assert.equal(position.playUser('g1f1'), false);
    assert.equal(position.result.success, true);
});

test('a stalemate attempt has specific lesson feedback and can be undone', () => {
    const item = lessons.find(lesson => lesson.id === 'avoid-stalemate');
    const position = new StudyPosition(item);
    assert.equal(position.playUser('c7b6'), false);
    assert.match(position.feedback, /пат/);
    assert.equal(position.chess.fen(), item.fen);
    assert.equal(position.playUser('c7b7'), true);
});

test('an endgame alternates sides and rejects invalid opponent moves', () => {
    const position = new StudyPosition(drills[0]);
    assert.equal(position.playOpponent('h6h7'), false);
    assert.equal(position.playUser('e1d2'), true);
    assert.equal(position.needsOpponent, true);
    assert.equal(position.playUser('h6h7'), false);
    assert.equal(position.playOpponent('h6h5'), false);
    assert.equal(position.needsOpponent, true);
    assert.equal(position.playOpponent('h6h7'), true);
    assert.equal(position.userTurn, true);
    assert.deepEqual(position.chess.history(), ['Kd2', 'Kh7']);
});

test('mate and draw complete only the appropriate endgame goals', () => {
    const fen = lessons.find(lesson => lesson.id === 'avoid-stalemate').fen;
    for (const [goal, move, success] of [
        ['mate', 'c7b7', true],
        ['mate', 'c7b6', false],
        ['draw', 'c7b6', true],
        ['draw', 'c7b7', false],
    ]) {
        const position = new StudyPosition({fen, player:'w', goal});
        assert.equal(position.playUser(move), true);
        assert.equal(position.result.success, success);
        assert.equal(position.needsOpponent, false);
    }
});

test('a promotion goal rejects immediately capturable queens', () => {
    const safe = new StudyPosition({fen:'8/4P1k1/8/8/8/8/8/K7 w - - 0 1', player:'w', goal:'promotion'});
    assert.equal(safe.playUser('e7e8q'), true);
    assert.equal(safe.result.success, true);

    const loose = new StudyPosition({fen:'8/4Pk2/8/8/8/8/8/K7 w - - 0 1', player:'w', goal:'promotion'});
    assert.equal(loose.playUser('e7e8q'), true);
    assert.equal(loose.result, null);
    assert.equal(loose.needsOpponent, true);
    assert.equal(loose.playOpponent('f7e8'), true);
    assert.equal(loose.result.success, false);

    const pat = new StudyPosition({fen:'8/k1P5/2K5/8/8/8/8/8 w - - 0 1', player:'w', goal:'promotion'});
    assert.equal(pat.playUser('c7c8q'), true);
    assert.equal(pat.chess.isStalemate(), true);
    assert.equal(pat.result.success, false);
});

test('leaving Study closes a pending search and discards its late result', async () => {
    const position = new StudyPosition(drills[0]);
    position.playUser('e1d2');
    let deliver, closes = 0;
    const engine = {
        evaluate:() => new Promise(resolve => { deliver = resolve; }),
        close:() => { closes++; },
    };
    const study = Object.assign(Object.create(Study.prototype), {
        active:true, ready:true, available:() => true, position, engine, render() {},
    });
    const pending = study.searchMove('reply');
    study.setActive(false);
    deliver([{best:'h6h7'}]);
    await pending;
    assert.equal(closes, 1);
    assert.equal(position.needsOpponent, true);
    assert.deepEqual(position.chess.history(), ['Kd2']);

    study.engine = {evaluate:async () => [{best:'h6h7'}]};
    study.setActive(true);
    await Promise.resolve();
    assert.equal(position.userTurn, true);
    assert.deepEqual(position.chess.history(), ['Kd2', 'Kh7']);
});

test('external activity blocks game changes and an unavailable engine result', async () => {
    let available = true;
    let deliver, closes = 0;
    const position = new StudyPosition(drills[0]);
    position.playUser('e1d2');
    const engine = {
        evaluate:() => new Promise(resolve => { deliver = resolve; }),
        close:() => { closes++; },
    };
    const study = Object.assign(Object.create(Study.prototype), {
        active:true, ready:true, available:() => available, position, engine, render() {},
    });
    const pending = study.searchMove('reply');
    available = false;
    study.select('lessons', 1);
    assert.equal(study.position, position);
    deliver([{best:'h6h7'}]);
    await pending;
    assert.equal(closes, 1);
    assert.equal(study.ready, false);
    assert.equal(position.needsOpponent, true);
});
