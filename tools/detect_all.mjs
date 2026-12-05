// Find diagrams on every rendered page of a book: node tools/detect_all.mjs DIR > boards.json
import { findBoards } from '../src/diagram.js';
import { PNG } from 'pngjs';
import { readFileSync, readdirSync } from 'node:fs';
const dir = process.argv[2];
const out = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith('.png')).sort()) {
  const png = PNG.sync.read(readFileSync(`${dir}/${f}`));
  const g = new Uint8Array(png.width * png.height);
  for (let i = 0; i < g.length; i++) g[i] = png.data[i * 4];
  const page = +f.match(/(\d+)\.png$/)[1];
  for (const b of findBoards(g, png.width, png.height)) out.push({ page, file: f, x: b.x, y: b.y, size: b.size });
}
console.log(JSON.stringify(out));
