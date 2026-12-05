// Build the web app into dist/: bundled JS + CSS, the HTML shell and the Stockfish engine files.
import { build } from 'esbuild';
import { cpSync, mkdirSync, copyFileSync, readdirSync } from 'node:fs';

mkdirSync('dist/engine', { recursive: true });
await build({
  entryPoints: { app: 'src/main.js' },
  bundle: true, minify: true, format: 'iife', target: ['es2022'],
  outdir: 'dist', loader: { '.css': 'css' }, legalComments: 'eof',
});
copyFileSync('src/index.html', 'dist/index.html');
const sf = 'node_modules/stockfish/src';
const js = readdirSync(sf).find((f) => /^stockfish-.*-lite-single-.*\.js$/.test(f));
copyFileSync(`${sf}/${js}`, 'dist/engine/stockfish.js');
copyFileSync(`${sf}/${js.replace(/\.js$/, '.wasm')}`, 'dist/engine/stockfish.wasm');
console.log('built dist/ with engine', js);
