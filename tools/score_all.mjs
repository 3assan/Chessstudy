import { checkerScore } from '../src/diagram.js';
import { PNG } from 'pngjs';
import { readFileSync } from 'node:fs';
const boards = JSON.parse(readFileSync('/tmp/book/boards.json'));
const cache = {};
for (const b of boards) {
  if (!cache[b.file]) { const png = PNG.sync.read(readFileSync('/tmp/book/pages/' + b.file)); const g = new Uint8Array(png.width * png.height); for (let i = 0; i < g.length; i++) g[i] = png.data[i * 4]; cache[b.file] = { g, w: png.width, h: png.height }; }
  const { g, w, h } = cache[b.file];
  b.score = checkerScore(g, w, h, b);
}
const hist = {};
for (const b of boards) { const k = (Math.floor(b.score * 10) / 10).toFixed(1) + (b.size >= 230 ? ' big' : ' small'); hist[k] = (hist[k] || 0) + 1; }
console.log(Object.entries(hist).sort());
