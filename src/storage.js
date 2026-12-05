// Studies are kept on this device. Each chapter is stored as PGN text, so comments, arrows and
// variations survive a reload and export cleanly; a finished game review is kept beside it.
// They live in IndexedDB, which has room for large book studies; localStorage (about 5 MB, which a
// book study could fill, after which nothing was saved at all) is only a fallback and the old home.
import * as IDB from './idb.js';
const KEY = 'fianchetto.v1';

export const uid = () => Math.random().toString(36).slice(2, 10);
const valid = (d) => d && Array.isArray(d.studies);

/** Quick first answer from localStorage (old data, or the fallback). */
export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const d = JSON.parse(raw); if (valid(d)) return d; }
  } catch (e) { /* storage unavailable */ }
  return { studies: [], current: null };
}
let useIdb = false;
/** The real store: IndexedDB if it works (moving old localStorage data over), else localStorage. */
export async function loadAll() {
  const d = await IDB.get(KEY);
  if (valid(d)) { useIdb = true; return d; }
  const old = load();
  if (await IDB.set(KEY, old)) {
    useIdb = true;
    try { localStorage.removeItem(KEY); } catch (e) { /* fine */ }
  }
  return old;
}

let timer = null;
let failed = false;
export let onError = null;
export function save(db, now = false) {
  clearTimeout(timer);
  const run = async () => {
    let ok = false;
    if (useIdb) ok = await IDB.set(KEY, JSON.parse(JSON.stringify(db)));
    else { try { localStorage.setItem(KEY, JSON.stringify(db)); ok = true; } catch (e) { ok = false; } }
    if (!ok && !failed && onError) onError();
    failed = !ok;
  };
  if (now) run(); else timer = setTimeout(run, 400);
}
export function setOnError(f) { onError = f; }

export function newStudy(name, chapters) {
  return { id: uid(), name, updated: Date.now(), chapters };
}
export function newChapter(name, pgn, orientation = 'white') {
  return { id: uid(), name, pgn, orientation };
}
