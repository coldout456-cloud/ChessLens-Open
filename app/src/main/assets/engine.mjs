import {parseInfo,uci} from './core.mjs';
import {gradeMove,moveTimes,nextPhase,openingFor,playLine,terminalScore,whiteScore} from './review.mjs';

export class UciEngine {
    constructor(worker=new Worker('./vendor/stockfish-19-lite-single.js')) {
        this.worker = worker;
        this.worker.onmessage = event => {
            for (const line of String(event.data).split(/\r?\n/)) this.consume?.(line.trim());
        };
        this.worker.onerror = event => {
            const error = Error(event.message || 'Ошибка загрузки Stockfish');
            this.failure = error;
            this.fail?.(error);
        };
    }

    run(commands,consume) {
        if (this.closed) return Promise.reject(Error('Анализ остановлен'));
        if (this.failure) return Promise.reject(this.failure);
        if (this.consume) return Promise.reject(Error('Движок занят'));
        return new Promise((resolve,reject)=>{
            const clean = () => {
                clearTimeout(timer);
                this.consume = this.fail = null;
            };
            const timer = setTimeout(()=>{
                this.failure = Error('Stockfish не ответил вовремя. Уменьши глубину.');
                this.fail(this.failure);
                this.close();
            },120000);
            this.fail = error=>{clean();reject(error);};
            this.consume = line=>{
                try {
                    const result = consume(line);
                    if (result !== undefined) {clean();resolve(result);}
                } catch (error) {this.fail(error);}
            };
            for (const command of commands) this.worker.postMessage(command);
        });
    }

    async init() {
        await this.run(['uci'],line=>line==='uciok' ? true : undefined);
        await this.run(['setoption name Threads value 1','setoption name Hash value 16','isready'],
            line=>line==='readyok' ? true : undefined);
    }

    evaluate(fen,depth,{only,paths=[],count=1}={}) {
        const lines = new Map();
        const position = 'position fen '+fen+(paths.length?' moves '+paths.join(' '):'');
        return this.run([`setoption name MultiPV value ${count}`,position,
            `go depth ${depth}`+(only?' searchmoves '+only:'')],line=>{
            const score = parseInfo(line);
            if (score) {
                const rank = score.rank || 1;
                if (!lines.has(rank) || lines.get(rank).depth <= score.depth) lines.set(rank,score);
            }
            if (!line.startsWith('bestmove ')) return;
            const best = line.split(/\s+/)[1];
            const top = lines.get(1);
            if (!top) throw Error('Stockfish не вернул оценку');
            if (!top.pv.length && best !== '(none)') top.pv = [best];
            return [...lines.values()].filter(s=>s.depth===top.depth).sort((a,b)=>(a.rank||1)-(b.rank||1))
                .map((s,i)=>({...s,best:i===0?best:s.pv[0]}));
        });
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        this.fail?.(Error('Анализ остановлен'));
        this.worker.terminate();
    }
}

export async function buildReport(Chess,game,engine,depth,book,onProgress) {
    const opening = openingFor(game.start,game.moves,game.headers,book);
    const times = moveTimes(game.headers,game.moves,game.comments);
    const rows = [], positions = [], paths = [];
    const board = new Chess(game.start);
    let phase;
    for (const [i,move] of game.moves.entries()) {
        const played = uci(move);
        const lines = await engine.evaluate(game.start,depth,{paths,count:2});
        const [best,second] = lines;
        const exact = lines.find(line=>line.best===played);
        const [actual] = exact ? [exact] : await engine.evaluate(game.start,depth,{paths,only:played});
        const evaluation = gradeMove({best,actual,same:best.best===played,book:i<opening.ply,second,played:move,
            line:playLine(Chess,move.before,best.pv.slice(0,2))});
        phase = nextPhase(Chess,move,i,opening.ply,phase);
        rows.push({...evaluation,san:move.san,from:move.from,to:move.to,color:move.color,before:move.before,
            after:move.after,played,bestEval:best,actualEval:actual,lines,phase,time:times[i]});
        positions.push(whiteScore(best,move.color));
        paths.push(played);
        board.move(played);
        onProgress(i+1);
    }
    const last = terminalScore(board) || (await engine.evaluate(game.start,depth,{paths}))[0];
    positions.push(whiteScore(last,board.turn()));
    return {pgn:game.pgn,headers:game.headers,start:game.start,depth,rows,positions,
        opening:opening.name,repetition:board.isThreefoldRepetition(),date:Date.now()};
}
