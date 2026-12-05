// Run the whole book reader (diagrams + notation) on a PDF in Node, the way the app does.
// node tools/book_pipeline.mjs BOOK.pdf RENDERED_PAGE_DIR(144dpi pNNN.png) MODEL.json FROM TO
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PNG } from 'pngjs';
import { readFileSync, existsSync } from 'node:fs';
import { findBoards, checkerScore, squareImages, placementFromLabels, decodeBoard } from '../src/diagram.js';
import { SquareNet } from '../src/squarenet.js';
import { linesFromItems, textWithDiagrams } from '../src/pagetext.js';
import { parseBook } from '../src/notation.js';
import * as T from '../src/tree.js';

const [pdf, dir, model, from = 1, to = 9999] = process.argv.slice(2);
const net = new SquareNet(JSON.parse(readFileSync(model)));
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(pdf)), verbosity: 0, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/' }).promise;
const pages = [], diagrams = [];
const dpi = 144;
for (let n = +from; n <= Math.min(+to, doc.numPages); n++) {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale: dpi / 72 });
  const f = `${dir}/p-${String(n).padStart(3, '0')}.png`;
  const ds = [];
  if (existsSync(f)) {
    const png = PNG.sync.read(readFileSync(f));
    const w = png.width, h = png.height, g = new Uint8Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = png.data[i * 4];
    for (const b of findBoards(g, w, h, { minSize: Math.round(w * 0.12) }).filter((b) => checkerScore(g, w, h, b) > 0.12)) {
      const reads = squareImages(g, w, h, b).map((img) => net.classify(img));
      const [ax, ay] = vp.convertToPdfPoint(b.x, b.y), [bx, by] = vp.convertToPdfPoint(b.x + b.size, b.y + b.size);
      const d = { id: diagrams.length, page: n, x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: Math.min(ay, by), y1: Math.max(ay, by), placement: placementFromLabels(decodeBoard(reads.map((r) => r.probs))), conf: Math.min(...reads.map((r) => r.p)) };
      diagrams.push(d); ds.push(d);
    }
  }
  pages.push({ page: n, text: textWithDiagrams(linesFromItems((await page.getTextContent()).items), ds) });
}
const t0 = Date.now();
const r = parseBook(pages, { lang: 'auto', diagrams });
console.log(`parse ${Date.now() - t0}ms lang ${r.lang} chapters ${r.games.length} moves ${r.moves}`, r.diagrams);
const fromDiag = r.games.filter((g) => g.fromDiagram);
console.log('games from move 1:', r.games.length - fromDiag.length, ' lines from diagrams:', fromDiag.length, ' of which with moves:', fromDiag.filter((g) => g.moves > 0).length, ' avg moves', (fromDiag.reduce((a, g) => a + g.moves, 0) / Math.max(1, fromDiag.length)).toFixed(1));
if (process.env.SHOW) for (const g of r.games.slice(0, +process.env.SHOW)) console.log(g.firstPage, g.fromDiagram ? 'D' : 'G', g.moves, g.tree.root.fen.split(' ').slice(0, 2).join(' '), '|', T.mainline(g.tree).slice(1).map((n) => n.san).join(' ').slice(0, 160));
