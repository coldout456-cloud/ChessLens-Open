import {readdir, copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {Chess} from 'chess.js';
import {openingKey} from './app/src/main/assets/review.mjs';
import {uci} from './app/src/main/assets/core.mjs';
const dest='app/src/main/assets/vendor';
await mkdir(dest,{recursive:true});
await writeFile(dest+'/package.json','{"type":"commonjs"}\n');
async function walk(dir){const out=[]; for(const f of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,f.name); if(f.isDirectory())out.push(...await walk(p));else out.push(p)}return out}
try { await copyFile('node_modules/chess.js/dist/esm/chess.js',dest+'/chess.mjs');
 const files=await walk('node_modules/stockfish');
 for(const ext of ['js','wasm']) {const f=files.find(x=>path.basename(x)===`stockfish-19-lite-single.${ext}`); if(!f)throw Error('Missing Stockfish '+ext); await copyFile(f,dest+'/'+path.basename(f));}
 for(const [pkg,name] of [['chess.js','CHESS_LICENSE'],['stockfish','STOCKFISH_LICENSE']]) {const fs=await readdir('node_modules/'+pkg); const f=fs.find(x=>/^(license|copying)(\.|$)/i.test(x)); if(f)await copyFile('node_modules/'+pkg+'/'+f,dest+'/'+name+'.txt');}
} catch(e){console.error('Run npm install before Gradle. '+e.message);process.exit(1)}

// Build a small position index at packaging time so the phone never parses the full database.
const table = (await readFile('data/openings.tsv','utf8')).trimEnd().split(/\r?\n/).slice(1);
const catalogue=[];
const openings = Object.create(null);
const entry = fen => openings[openingKey(fen)] ??= ['',[]];
for (const row of table) {
    const [eco,name,pgn] = row.split('\t');
    const chess = new Chess();
    chess.loadPgn(pgn);
    catalogue.push([eco,name,chess.history().join(" ")]);
    for (const move of chess.history({verbose:true})) {
        const choices = entry(move.before)[1], token = uci(move);
        if (!choices.includes(token)) choices.push(token);
    }
    const named = entry(chess.fen());
    if (!named[0]) named[0] = eco+' · '+name;
}
await writeFile(dest+'/openings.json',JSON.stringify(openings));

await writeFile(dest+'/catalogue.json',JSON.stringify(catalogue));
