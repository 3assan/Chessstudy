// Reads the moves of a book off the main thread: on a phone this takes several seconds,
// during which the page would not answer taps.
import { parseBook } from './notation.js';
import { setIdPrefix } from './tree.js';
setIdPrefix('w' + Math.random().toString(36).slice(2, 6));
self.onmessage = (e) => {
  const { id, pages, opts } = e.data;
  try { self.postMessage({ id, result: parseBook(pages, opts) }); } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
