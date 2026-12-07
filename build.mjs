// Build the web app into dist/: bundled JS + CSS, the HTML shell, the Stockfish engine
// and pdf.js's worker and font data (loaded only when a PDF book is opened).
import { build } from 'esbuild';
import { cpSync, mkdirSync, copyFileSync, readdirSync, rmSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/engine', { recursive: true });
await build({
  entryPoints: { app: 'src/main.js', 'parse-worker': 'src/parse-worker.js' },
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
cpSync('public', 'dist', { recursive: true });
// service worker for the website: precache everything except pdf.js font data (fetched when needed)
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!['cmaps', 'standard_fonts'].includes(f)) walk(p); } else files.push(p.slice(5)); } };
walk('dist');
const hash = createHash('sha256');
for (const f of files.sort()) hash.update(f).update(readFileSync('dist/' + f));
const core = ['./', ...files.filter((f) => !/\.svg$|icon-1024|sw\.js$/.test(f)).map((f) => './' + f.replace(/\\/g, '/'))];
writeFileSync('dist/sw.js', readFileSync('src/sw-template.js', 'utf8').replace('__VERSION__', 'fianchetto-' + hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(core)));
console.log('built dist/ with engine', js, '·', files.length, 'files');
