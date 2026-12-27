// Run only after prepare-assets. Verifies the actual packaged engine in Node, not Android WebView.
import {spawn} from 'node:child_process';
import {Chess} from 'chess.js';
import assert from 'node:assert/strict';
import {parseInfo} from '../app/src/main/assets/core.mjs';
const chess = new Chess();
chess.loadPgn('1. f3 e5 2. g4 Qh4# 0-1');
assert.equal(chess.history().length,4);
assert.equal(chess.isCheckmate(),true);
const fen=chess.history({verbose:true})[3].before;
const child=spawn(process.execPath,['app/src/main/assets/vendor/stockfish-19-lite-single.js'],{stdio:['pipe','pipe','inherit']});
// No "type: module" for vendor Stockfish's Node CLI entry point.
let phase=0, buf='', score=null;
const timer=setTimeout(()=>{console.error('Stockfish smoke test timed out');child.kill();process.exitCode=1;},45000);
function finish(error){clearTimeout(timer);if(error){console.error(error);process.exitCode=1;}child.kill();}
child.on('error',finish);
child.on('exit',()=>{clearTimeout(timer);if(phase!==3)process.exitCode=1;});
child.stdout.on('data',data=>{buf+=data;let lines=buf.split(/\r?\n/);buf=lines.pop();for(const line of lines){try{
 if(phase===0&&line.trim()==='uciok'){phase=1;child.stdin.write('isready\n');}
 else if(phase===1&&line.trim()==='readyok'){phase=2;child.stdin.write('position fen '+fen+'\ngo depth 8\n');}
 else if(phase===2){score=parseInfo(line)||score;if(line.startsWith('bestmove ')){assert.equal(line.split(' ')[1],'d8h4');assert.ok(score);phase=3;console.log('PASS: Stockfish UCI and PGN mate test');finish();}}
}catch(e){finish(e);}}});
child.stdin.on('error',finish);child.stdin.write('uci\n');
