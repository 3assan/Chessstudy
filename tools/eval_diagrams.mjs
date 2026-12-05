// Check the diagram reader on hand-labelled book diagrams.
// node tools/eval_diagrams.mjs MODEL.json LABELS.json PAGE_DIR
import { squareImages, placementFromLabels, decodeBoard } from '../src/diagram.js';
import { SquareNet } from '../src/squarenet.js';
import { PNG } from 'pngjs';
import { readFileSync } from 'node:fs';

const [model, labels, dir] = process.argv.slice(2);
const net = new SquareNet(JSON.parse(readFileSync(model)));
const boards = JSON.parse(readFileSync(labels));
const expand = (fen) => fen.split('/').map((r) => r.replace(/\d/g, (d) => '.'.repeat(+d))).join('');
let ok = 0, all = 0, perfect = 0;
for (const b of boards) {
  const png = PNG.sync.read(readFileSync(`${dir}/${b.file}`));
  const g = new Uint8Array(png.width * png.height);
  for (let i = 0; i < g.length; i++) g[i] = png.data[i * 4];
  const t0 = Date.now();
  const labs = decodeBoard(squareImages(g, png.width, png.height, b).map((img) => net.classify(img).probs));
  const fen = placementFromLabels(labs);
  const a = expand(fen), e = expand(b.fen);
  let right = 0;
  const wrong = [];
  for (let i = 0; i < 64; i++) if (a[i] === e[i]) right++; else wrong.push(`${'abcdefgh'[i % 8]}${8 - (i >> 3)}:${e[i]}->${a[i]}`);
  ok += right; all += 64; if (right === 64) perfect++;
  console.log(`p${b.page} ${right}/64 ${Date.now() - t0}ms ${wrong.join(' ')}`);
}
console.log(`squares ${ok}/${all} (${((100 * ok) / all).toFixed(1)}%), boards fully right ${perfect}/${boards.length}`);
