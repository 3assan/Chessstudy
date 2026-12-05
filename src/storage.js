// Studies are kept on this device (localStorage). Each chapter is stored as PGN text,
// so evaluations, comments, arrows and variations survive a reload and export cleanly.
const KEY = 'fianchetto.v1';

export const uid = () => Math.random().toString(36).slice(2, 10);

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const d = JSON.parse(raw); if (d && Array.isArray(d.studies)) return d; }
  } catch (e) { /* storage unavailable */ }
  return { studies: [], current: null };
}

let timer = null;
export function save(db, now = false) {
  clearTimeout(timer);
  const run = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* full or blocked */ } };
  if (now) run(); else timer = setTimeout(run, 400);
}

export function newStudy(name, chapters) {
  return { id: uid(), name, updated: Date.now(), chapters };
}
export function newChapter(name, pgn, orientation = 'white') {
  return { id: uid(), name, pgn, orientation };
}
