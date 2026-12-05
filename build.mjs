// Build the web app into dist/: bundled JS + CSS, the HTML shell, the Stockfish engine
// and pdf.js's worker and font data (loaded only when a PDF book is opened).
import { build } from 'esbuild';
import { cpSync, mkdirSync, copyFileSync, readdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/engine', { recursive: true });
await build({
  entryPoints: { app: 'src/main.js' },
  bundle: true, minify: true, format: 'esm', splitting: true, target: ['es2022'],
  outdir: 'dist', chunkNames: 'chunks/[name]-[hash]', loader: { '.css': 'css' }, legalComments: 'eof',
});
copyFileSync('src/index.html', 'dist/index.html');
const pdf = 'node_modules/pdfjs-dist';
const sf = 'node_modules/stockfish/src';
const js = readdirSync(sf).find((f) => /^stockfish-.*-lite-single-.*\.js$/.test(f));
copyFileSync(`${sf}/${js}`, 'dist/engine/stockfish.js');
copyFileSync(`${sf}/${js.replace(/\.js$/, '.wasm')}`, 'dist/engine/stockfish.wasm');
copyFileSync(`${pdf}/build/pdf.worker.min.mjs`, 'dist/pdf.worker.min.mjs');
mkdirSync('dist/wasm', { recursive: true });
for (const f of ['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm', 'jbig2_nowasm_fallback.js', 'openjpeg_nowasm_fallback.js']) copyFileSync(`${pdf}/wasm/${f}`, `dist/wasm/${f}`);
mkdirSync('dist/models', { recursive: true });
copyFileSync('models/squarenet.json', 'dist/models/squarenet.json');
cpSync(`${pdf}/cmaps`, 'dist/cmaps', { recursive: true });
cpSync(`${pdf}/standard_fonts`, 'dist/standard_fonts', { recursive: true });
console.log('built dist/ with engine', js);
