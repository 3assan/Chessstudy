// PDF books: loading, page text and page images, via pdf.js (Apache-2.0), loaded only when a book is opened.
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
    isEvalSupported: false,
  }).promise;
  let title = '';
  try { const m = await doc.getMetadata(); title = (m.info && m.info.Title) || ''; } catch (e) { /* no metadata */ }
  return { doc, title, pages: doc.numPages, text: new Map() };
}

/** Text of one page, with line breaks where the lines change. */
export async function pageText(book, n) {
  if (book.text.has(n)) return book.text.get(n);
  const page = await book.doc.getPage(n);
  const tc = await page.getTextContent();
  let out = '';
  let lastY = null;
  let lastX = null;
  for (const it of tc.items) {
    if (!('str' in it)) continue;
    const [, , , d, x, y] = it.transform;
    const h = Math.abs(d) || it.height || 10;
    if (lastY !== null && Math.abs(y - lastY) > h * 0.6) { out += '\n'; lastX = null; }
    else if (lastX !== null && x - lastX > h * 0.12 && !/\s$/.test(out) && !/^\s/.test(it.str)) out += ' ';
    out += it.str;
    lastY = y;
    lastX = x + (it.width || 0);
    if (it.hasEOL) { out += '\n'; lastX = null; }
  }
  page.cleanup();
  book.text.set(n, out);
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
