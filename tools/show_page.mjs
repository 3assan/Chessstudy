// Print the text the reader sees for a page (with diagram markers) and the chapters it makes.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PNG } from 'pngjs';
import { readFileSync } from 'node:fs';
import { findBoards, checkerScore, squareImages, placementFromLabels, decodeBoard } from '../src/diagram.js';
import { SquareNet } from '../src/squarenet.js';
import { linesFromItems, textWithDiagrams } from '../src/pagetext.js';
import { parseBook } from '../src/notation.js';
import * as T from '../src/tree.js';
const [pdf, dir, model, from, to] = process.argv.slice(2);
const net = new SquareNet(JSON.parse(readFileSync(model)));
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(pdf)), verbosity: 0, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/' }).promise;
const pages = [], diagrams = [];
for (let n = +from; n <= +to; n++) {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale: 2 });
  const png = PNG.sync.read(readFileSync(`${dir}/p-${String(n).padStart(3, '0')}.png`));
  const w = png.width, h = png.height, g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = png.data[i * 4];
  const ds = [];
  for (const b of findBoards(g, w, h, { minSize: Math.round(w * 0.12) }).filter((b) => checkerScore(g, w, h, b) > 0.12)) {
    const [ax, ay] = vp.convertToPdfPoint(b.x, b.y), [bx, by] = vp.convertToPdfPoint(b.x + b.size, b.y + b.size);
    const d = { id: diagrams.length, page: n, x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: Math.min(ay, by), y1: Math.max(ay, by), placement: placementFromLabels(decodeBoard(squareImages(g, w, h, b).map((img) => net.classify(img).probs))) };
    diagrams.push(d); ds.push(d);
  }
  const lines = linesFromItems((await page.getTextContent()).items);
  if (process.env.LINES) for (const l of lines) console.log(`  [${l.x0.toFixed(0)}-${l.x1.toFixed(0)} y${l.y.toFixed(0)}] ${l.text.slice(0, 90)}`);
  if (process.env.LINES) for (const d of ds) console.log(`  D${d.id} x${d.x0.toFixed(0)}-${d.x1.toFixed(0)} y${d.y0.toFixed(0)}-${d.y1.toFixed(0)}`);
  pages.push({ page: n, text: textWithDiagrams(lines, ds) });
}
if (process.env.TEXT) console.log(pages.map((p) => p.text).join('\n'));
const r = parseBook(pages, { lang: 'en', diagrams });
for (const g of r.games) console.log(`\n== p${g.firstPage} ${g.fromDiagram ? 'D' + g.diagram : 'game'} ${g.tree.root.fen.split(' ').slice(0, 2).join(' ')}\n   root: ${(g.tree.root.comment || '').slice(0, 160)}\n   moves: ${T.toPgn(g.tree).split('\n\n')[1].replace(/\s+/g, ' ').slice(0, 260)}`);
