import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {UciEngine} from '../app/src/main/assets/engine.mjs';

export function nativeEngine() {
    const child=spawn('/usr/games/stockfish',[],{stdio:['pipe','pipe','inherit']});
    const worker={
        postMessage(command) { child.stdin.write(command+'\n'); },
        terminate() { child.kill(); }
    };
    createInterface({input:child.stdout}).on('line',data=>worker.onmessage({data}));
    const failed=()=>worker.onerror({message:'Stockfish exited'});
    child.on('error',failed);
    child.stdin.on('error',failed);
    child.on('exit',failed);
    const engine=new UciEngine(worker);
    engine.init=async()=>{
        await engine.run(['uci'],line=>line==='uciok'?true:undefined);
        await engine.run(['setoption name Threads value 2','setoption name Hash value 96','isready'],
            line=>line==='readyok'?true:undefined);
    };
    return engine;
}
