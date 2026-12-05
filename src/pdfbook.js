// PDF books: loading, page text and page images, via pdf.js (Apache-2.0), loaded only when a book is opened.
import { toGray, findBoards, checkerScore, squareImages, placementFromLabels, decodeBoard } from './diagram.js';
import { SquareNet } from './squarenet.js';
import { linesFromItems, textWithDiagrams } from './pagetext.js';

let lib = null;
async function pdfjs() {
  if (!lib) {
    lib = await import('pdfjs-dist');
    lib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', document.baseURI).href;
  }
  return lib;
}

export async function openPdf(data) {
  const L = await pdfjs();
  const doc = await L.getDocument({
    data,
    cMapUrl: new URL('cmaps/', document.baseURI).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', document.baseURI).href,
    wasmUrl: new URL('wasm/', document.baseURI).href, // JBIG2 and JPEG 2000 decoders: scanned books need them
    isEvalSupported: false,
  }).promise;
  let title = '';
  try { const m = await doc.getMetadata(); title = (m.info && m.info.Title) || ''; } catch (e) { /* no metadata */ }
  return { doc, title, pages: doc.numPages, text: new Map(), diagrams: new Map() };
}

/** Text of one page, with line breaks, and a ⟦Dn⟧ marker where each found diagram stands in the text. */
export async function pageText(book, n, diagrams = []) {
  const key = n + ':' + diagrams.map((d) => d.id).join(',');
  if (book.text.has(key)) return book.text.get(key);
  const page = await book.doc.getPage(n);
  const out = textWithDiagrams(linesFromItems((await page.getTextContent()).items), diagrams);
  page.cleanup();
  book.text.set(key, out);
  return out;
}

let net = null;
async function squareNet() {
  if (!net) {
    const r = await fetch(new URL('models/squarenet.json', document.baseURI).href);
    net = new SquareNet(await r.json());
  }
  return net;
}

/**
 * Find and read the chess diagrams on a page. Returns [{ x0, y0, x1, y1 (PDF points), placement, conf, box (render px), thumb }].
 * Ids are assigned by the caller.
 */
export async function pageDiagrams(book, n) {
  if (book.diagrams.has(n)) return book.diagrams.get(n);
  const page = await book.doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const scale = 900 / base.width;
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const w = canvas.width, h = canvas.height;
  const g = toGray(ctx.getImageData(0, 0, w, h).data, w, h);
  const frames = findBoards(g, w, h, { minSize: Math.round(w * 0.12) });
  const found = frames.filter((b) => checkerScore(g, w, h, b) > 0.12);
  book.debug = { page: n, w, h, frames: frames.length, boards: found.length, url: window.__diagDebug ? canvas.toDataURL('image/png') : '' };
  const out = [];
  if (found.length) {
    const sn = await squareNet();
    for (const b of found) {
      const reads = squareImages(g, w, h, b).map((img) => sn.classify(img));
      const labels = decodeBoard(reads.map((r) => r.probs));
      const [px0, py0] = vp.convertToPdfPoint(b.x, b.y);
      const [px1, py1] = vp.convertToPdfPoint(b.x + b.size, b.y + b.size);
      const tc = document.createElement('canvas');
      tc.width = tc.height = 160;
      tc.getContext('2d').drawImage(canvas, b.x, b.y, b.size, b.size, 0, 0, 160, 160);
      out.push({
        page: n,
        x0: Math.min(px0, px1), x1: Math.max(px0, px1), y0: Math.min(py0, py1), y1: Math.max(py0, py1),
        box: { x: b.x / w, y: b.y / h, size: b.size / w },
        labels,
        conf: Math.min(...reads.map((r) => r.p)),
        placement: placementFromLabels(labels),
        thumb: tc.toDataURL('image/png'),
      });
    }
  }
  page.cleanup();
  book.diagrams.set(n, out);
  return out;
}

let renderTask = null;
export async function renderPage(book, n, canvas) {
  if (renderTask) { try { renderTask.cancel(); } catch (e) { /* already done */ } }
  const page = await book.doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const cssW = canvas.parentElement.clientWidth || 600;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const vp = page.getViewport({ scale: (cssW / base.width) * dpr });
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  canvas.style.width = cssW + 'px';
  canvas.style.height = Math.floor(vp.height / dpr) + 'px';
  renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
  try { await renderTask.promise; } catch (e) { if (e && e.name !== 'RenderingCancelledException') throw e; }
  renderTask = null;
}
