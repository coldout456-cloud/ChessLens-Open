import assert from 'node:assert/strict';
import {test} from 'node:test';
import {acceptsDraw,finishBotGame,newBotGame,playBotGameMove,restoreBotGame,saveBotGame} from '../app/src/main/assets/bot-model.mjs';
import {BotPlay} from '../app/src/main/assets/bot-play.mjs';
import {Chess} from '../app/src/main/assets/vendor/chess.mjs';

const play=(game,...tokens)=>tokens.forEach(token=>assert.ok(playBotGameMove(game,token),token));

test('picking black or a random color assigns correct PGN players',()=>{
    const game=newBotGame('quartz','random',{random:()=>.75,startedAt:Date.UTC(2026,1,3)});
    assert.equal(game.side,'b');
    assert.equal(game.chess.turn(),'w');
    assert.equal(game.chess.getHeaders().White,'Кварц');
    assert.equal(game.chess.getHeaders().Black,'Игрок');
    assert.equal(game.chess.getHeaders().Date,'2026.02.03');
    assert.equal(newBotGame('brook','random',{random:()=>.25}).side,'w');
});

test('promotion requires a legal piece and retains the chosen piece after save',()=>{
    const game=newBotGame('pole','w');
    play(game,'a2a4','h7h5','a4a5','h5h4','a5a6','h4h3','a6b7','h3g2');
    assert.equal(playBotGameMove(game,'b7a8'),null);
    assert.equal(playBotGameMove(game,'b7a8k'),null);
    assert.equal(playBotGameMove(game,'b7a8n').promotion,'n');
    const resumed=restoreBotGame(saveBotGame(game));
    assert.equal(resumed.chess.get('a8').type,'n');
    assert.equal(resumed.chess.fen(),game.chess.fen());
    assert.equal(resumed.chess.turn(),'b');
});

test('a completed mate has a reviewable result and rejects extra moves',()=>{
    const game=newBotGame('brook','w');
    play(game,'f2f3','e7e5','g2g4','d8h4');
    assert.deepEqual(game.outcome,{reason:'checkmate',result:'0-1'});
    assert.equal(playBotGameMove(game,'h2h3'),null);
    const input=JSON.parse(saveBotGame(game));
    input.moves.push('h2h3');
    assert.equal(restoreBotGame(JSON.stringify(input)),null);
    const restored=restoreBotGame(saveBotGame(game));
    const review=new Chess();
    review.loadPgn(restored.chess.pgn());
    assert.equal(review.getHeaders().Result,'0-1');
    assert.equal(review.history().length,4);
    assert.equal(review.isCheckmate(),true);
});

test('a resumed board counts repetitions across the save boundary',()=>{
    const game=newBotGame('brook','w');
    const cycle=['g1f3','g8f6','f3g1','f6g8'];
    play(game,...cycle);
    assert.equal(game.outcome,null);
    const resumed=restoreBotGame(saveBotGame(game));
    play(resumed,...cycle);
    assert.deepEqual(resumed.outcome,{reason:'repetition',result:'1/2-1/2'});
    assert.equal(restoreBotGame(saveBotGame(resumed)).chess.getHeaders().Result,'1/2-1/2');
});

test('stalemate, insufficient material, fifty moves and resignation against a lone king draw',()=>{
    const game=newBotGame('brook','w');
    game.chess.load('k7/2Q5/2K5/8/8/8/8/8 b - - 0 1');
    assert.deepEqual(finishBotGame(game),{reason:'stalemate',result:'1/2-1/2'});

    const kings=newBotGame('brook','w');
    kings.chess.load('8/8/8/8/8/1k6/8/K7 w - - 0 1');
    assert.deepEqual(finishBotGame(kings),{reason:'material',result:'1/2-1/2'});

    const fifty=newBotGame('brook','w');
    fifty.chess.load('8/8/8/8/8/1k6/7R/K7 w - - 99 50');
    play(fifty,'h2g2');
    assert.deepEqual(fifty.outcome,{reason:'fifty-moves',result:'1/2-1/2'});

    const resigned=newBotGame('brook','w');
    resigned.chess.load('8/8/8/8/8/1k6/7R/K7 w - - 0 1');
    assert.deepEqual(finishBotGame(resigned,'resigned'),{reason:'resigned-material',result:'1/2-1/2'});
});

test('resignation and agreed draws produce results without inventing moves',()=>{
    const game=newBotGame('pole','b');
    assert.equal(finishBotGame(game,'agreed'),null);
    play(game,'e2e4');
    assert.deepEqual(finishBotGame(game,'resigned'),{reason:'resigned',result:'1-0'});
    const resigned=restoreBotGame(saveBotGame(game));
    assert.equal(resigned.chess.getHeaders().Result,'1-0');
    assert.equal(resigned.moves.length,1);

    const draw=newBotGame('quartz','w');
    play(draw,'d2d4','d7d5');
    assert.deepEqual(finishBotGame(draw,'agreed'),{reason:'agreed',result:'1/2-1/2'});
    assert.equal(restoreBotGame(saveBotGame(draw)).chess.getHeaders().Result,'1/2-1/2');
    assert.equal(acceptsDraw({kind:'cp',value:-35}),true);
    assert.equal(acceptsDraw({kind:'cp',value:36}),false);
    assert.equal(acceptsDraw({kind:'cp',value:null}),false);
    assert.equal(acceptsDraw({kind:'mate',value:1}),false);
});

test('an inactive bot never applies an old reply and resumes with a fresh engine',async t=>{
    const workers=[];
    const original=globalThis.Worker;
    t.after(()=>{globalThis.Worker=original;});
    globalThis.Worker=class {
        constructor() {this.commands=[];workers.push(this);}

        postMessage(command) {
            this.commands.push(command);
            if (command==='uci') queueMicrotask(()=>this.emit('uciok'));
            if (command==='isready') queueMicrotask(()=>this.emit('readyok'));
        }

        emit(data) {this.onmessage({data});}

        terminate() {this.closed=true;}
    };

    const flush=()=>new Promise(resolve=>setImmediate(resolve));
    const game=newBotGame('brook','b');
    let available=true, saves=0;
    const controller=Object.assign(Object.create(BotPlay.prototype),{
        game,active:false,permitted:false,coach:{select:{value:'none'}},
        canPlay(){return this.active && available;},render(){},persist(){saves++;}
    });
    controller.setActive(true);
    await flush();
    assert.ok(workers[0].commands.includes('setoption name Skill Level value 0'));
    assert.ok(workers[0].commands.includes('go depth 4'));
    workers[0].emit('info depth 4 score cp 20 pv d2d4\nbestmove d2d4');
    controller.setActive(false);
    await flush();
    assert.equal(workers[0].closed,true);
    assert.equal(game.moves.length,0);

    controller.setActive(true);
    await flush();
    workers[1].emit('info depth 4 score cp 20 pv e2e4\nbestmove e2e4');
    available=false;
    await flush();
    assert.equal(game.moves.length,0);

    available=true;
    controller.refreshAvailability();
    await flush();
    workers[2].emit('info depth 4 score cp 20 pv e2e4\nbestmove e2e4');
    await flush();
    assert.equal(workers[2].closed,true);
    assert.equal(game.moves[0].san,'e4');
    assert.equal(controller.humanTurn(),true);
    assert.equal(saves,1);
});
