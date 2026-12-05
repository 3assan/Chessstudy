import { findBoards, squareImages } from '../src/diagram.js';
import { PNG } from 'pngjs';
import { readFileSync, writeFileSync } from 'node:fs';
for (const f of process.argv.slice(2)) {
  const png = PNG.sync.read(readFileSync(f));
  const g = new Uint8Array(png.width * png.height);
  for (let i = 0; i < g.length; i++) g[i] = png.data[i * 4];
  const t0 = Date.now();
  const b = findBoards(g, png.width, png.height);
  console.log(f, png.width + 'x' + png.height, Date.now() - t0 + 'ms', JSON.stringify(b.map(({x,y,size})=>({x,y,size}))));
}
