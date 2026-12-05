// Turn the text of a chess book into game trees.
// Every move is checked for legality, so prose that happens to look like a move is left as text.
import * as T from './tree.js';

export const LANGS = {
  en: { label: 'English (K Q R B N)', map: {} },
  de: { label: 'German (K D T L S)', map: { D: 'Q', T: 'R', L: 'B', S: 'N' } },
  fr: { label: 'French (R D T F C)', map: { R: 'K', D: 'Q', T: 'R', F: 'B', C: 'N' } },
  es: { label: 'Spanish / Italian (R D T A C)', map: { R: 'K', D: 'Q', T: 'R', A: 'B', C: 'N' } },
  nl: { label: 'Dutch (K D T L P)', map: { D: 'Q', T: 'R', L: 'B', P: 'N' } },
};

const FIGURINES = { '♔': 'K', '♚': 'K', '♕': 'Q', '♛': 'Q', '♖': 'R', '♜': 'R', '♗': 'B', '♝': 'B', '♘': 'N', '♞': 'N', '♙': '', '♟': '' };
const POS_NAG = { '=': 10, '∞': 13, '⩲': 14, '+=': 14, '+/=': 14, '⩱': 15, '=+': 15, '=/+': 15, '±': 16, '+/-': 16, '∓': 17, '-/+': 17, '+-': 18, '+−': 18, '-+': 19, '−+': 19 };
const MOVE_NAG = { '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6 };
const SAN_RE = /^(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=?[QRBN])?)[+#]?$/;
const NUM_RE = /^(\d{1,3})(\.\.\.|\.|…)$/;
const RESULT_RE = /^(1-0|0-1|½-½|1\/2-1\/2)$/;

/** Normalise typography that varies between books. */
export function normaliseText(s) {
  return s
    .replace(/[♔♚♕♛♖♜♗♝♘♞♙♟]/g, (c) => FIGURINES[c])
    .replace(/[‒–—−]/g, '-')
    .replace(/…/g, '...')
    .replace(/×/g, 'x')
    .replace(/\b0-0-0\b/g, 'O-O-O').replace(/\b0-0\b/g, 'O-O')
    .replace(/†/g, '+').replace(/‡/g, '#')
    .replace(/([a-h][18])\(([QRBNDTLSFCA])\)/g, '$1=$2')
    .replace(/(\d{1,3})(\.{1,3})(?=\S)/g, '$1$2 ') // "12.Rxd7" -> "12. Rxd7"
    .replace(/([()[\]])/g, ' $1 ');
}

function tokenize(pages) {
  const toks = [];
  for (const p of pages) {
    const lines = p.text.replace(/([a-z])-\n([a-z])/g, '$1$2').split('\n');
    for (const line of lines) {
      let first = true;
      for (const w of normaliseText(line).split(/\s+/)) if (w) { toks.push({ w, page: p.page, nl: first }); first = false; }
    }
  }
  return toks;
}

function splitSuffix(w) {
  const m = w.match(/^(.*?)([!?]{1,2})?([,;:.]*)$/);
  return { core: m[1], nag: m[2] ? MOVE_NAG[m[2]] : 0 };
}
const isSymbol = (c) => /[^\x21-\x7E]/.test(c);
function toSan(core, map) {
  let s = core.replace(/:/g, 'x');
  const lead = s[0];
  let wild = '';
  if (lead && isSymbol(lead)) {
    if (lead in map) s = map[lead] + s.slice(1);
    else { wild = lead; s = 'N' + s.slice(1); }
  }
  s = s.replace(/[^\x00-\x7F]/g, (c) => (c in map ? map[c] : c));
  if (/^O-O/.test(s)) return SAN_RE.test(s) ? { san: s } : null;
  s = s.replace(/[A-Z]/g, (c) => map[c] || c);
  s = s.replace(/^([a-h]x?[a-h]?[18])([QRBN])([+#]?)$/, '$1=$2$3');
  s = s.replace(/^([KQRBN])-?/, '$1').replace(/^([a-h][1-8])-([a-h][1-8])/, '$2');
  if (!SAN_RE.test(s)) return null;
  return wild ? { san: s.slice(1), wild } : { san: s };
}

function guessHeaders(text) {
  const h = {};
  const tail = text.slice(-400);
  const m = tail.match(/([A-Z][A-Za-z.'À-ſ]+(?: [A-Z][A-Za-z.'À-ſ]+){0,2})\s*-\s*([A-Z][A-Za-z.'À-ſ]+(?: [A-Z][A-Za-z.'À-ſ]+){0,2})/g);
  if (m) {
    const last = m[m.length - 1].split(/\s*-\s*/);
    h.White = last[0]; h.Black = last[1];
  }
  const y = tail.match(/\b(1[5-9]\d\d|20[0-4]\d)\b/g);
  if (y) h.Date = y[y.length - 1] + '.??.??';
  const g = tail.match(/\b(?:Game|Partie|Partida|Partita|Example)\s+(\d+)/i);
  if (g) h.Round = g[1];
  return h;
}

/**
 * pages: [{ page, text }]. options: { lang: 'auto'|'en'|..., split: true, symbols: { '<char>': 'N' } }.
 * Returns { games: [{ tree, firstPage, lastPage, moves }], moves, fragments: [{ page, text }], unknown: [[char, count]], lang }.
 */
export function parseBook(pages, opts = {}) {
  if (!opts.lang || opts.lang === 'auto') {
    let best = null;
    for (const lang of Object.keys(LANGS)) {
      const r = parseBook(pages, { ...opts, lang });
      if (!best || r.moves > best.moves) best = r;
    }
    return best;
  }
  const map = { ...LANGS[opts.lang].map, ...(opts.symbols || {}) };
  const split = opts.split !== false;
  const toks = tokenize(pages);
  const games = [];
  const fragments = [];
  const unknown = new Map();
  let g = null;
  let cursor = null;
  let pendingNum = null;
  let lastWasMove = false;
  let depth = 0;
  let text = [];
  let total = 0;

  const flushText = (node) => {
    const t = text.join(' ').replace(/\s+([,.;:!?)])/g, '$1').trim();
    text = [];
    if (!t || !node) return t;
    const clipped = t.length > 1500 ? '… ' + t.slice(-1500) : t;
    node.comment = node.comment ? node.comment + ' ' + clipped : clipped;
    return t;
  };
  const startGame = (page) => {
    const before = text.join(' ');
    const tree = T.newTree(T.INITIAL_FEN, guessHeaders(before));
    g = { tree, firstPage: page, lastPage: page, moves: 0 };
    games.push(g);
    const intro = text.slice(-40);
    text = intro; // keep only the lead-in as the game's opening comment
    flushText(tree.root);
    cursor = tree.root;
  };
  // A piece symbol the text layer does not name: work out the piece from the legal moves, and learn it.
  const votes = new Map();
  let parsed = null;
  const PIECES = ['N', 'B', 'R', 'Q', 'K'];
  // legal options for a parsed token from a FEN, respecting a printed + or #
  const options = (fen, p) => {
    const cands = p.wild ? PIECES.map((x) => x + p.san) : [p.san];
    const out = [];
    for (const c of cands) {
      const r = T.sanPlayFen(fen, c);
      if (!r) continue;
      if (/#$/.test(c) && !r.mate) continue;
      if (/\+$/.test(c) && !r.check) continue;
      // a printed file or rank (Nbd7) means two such pieces could go there: it must be needed
      if (p.wild && c.replace(/[+#]$/, '').replace('x', '').length > r.san.replace(/[+#]$/, '').replace('x', '').length) continue;
      out.push({ san: c, fen: r.fen, quiet: !/[+#]$/.test(c) && r.check });
    }
    return out;
  };
  // How far the printed main line stays legal after a choice: a small beam search that skips
  // notes and side lines, and keeps several readings alive when a symbol fits more than one piece.
  const follow = (fen0, j, ply) => {
    let hyps = [{ fen: fen0, n: 0, pen: 0 }];
    let afterMove = true;
    let steps = 0;
    const best = () => hyps.reduce((a, h) => (h.n * 10 - h.pen > a ? h.n * 10 - h.pen : a), -1e9);
    while (j < toks.length && steps++ < 800) {
      const t = toks[j].w;
      if (t === '(' || t === '[') { let d = 1; j++; while (j < toks.length && d) { if (toks[j].w === '(' || toks[j].w === '[') d++; else if (toks[j].w === ')' || toks[j].w === ']') d--; j++; } afterMove = false; continue; }
      const nm = t.match(NUM_RE);
      if (nm) {
        const at = (+nm[1] - 1) * 2 + (nm[2] !== '.' ? 1 : 0);
        if (at > ply) break;
        if (at < ply) { // a side line printed without brackets: skip to where the main line resumes
          j++;
          // the main line usually resumes on a new line; take the first such number, else the first match
          let firstMatch = -1;
          const stop = Math.min(toks.length, j + 400);
          for (; j < stop; j++) {
            const m2 = toks[j].w.match(NUM_RE);
            if (m2 && (+m2[1] - 1) * 2 + (m2[2] !== '.' ? 1 : 0) === ply) { if (toks[j].nl) break; if (firstMatch < 0) firstMatch = j; }
          }
          if (j >= stop) { if (firstMatch < 0) break; j = firstMatch; }
          continue;
        }
        afterMove = true; j++; continue;
      }
      if (POS_NAG[t] || MOVE_NAG[t]) { j++; continue; }
      const p2 = afterMove ? toSan(splitSuffix(t).core, map) : null;
      if (!p2) { if (RESULT_RE.test(t)) break; afterMove = false; j++; continue; }
      const next = [];
      const seenF = new Set();
      for (const h of hyps) for (const o of options(h.fen, p2)) if (!seenF.has(o.fen)) { seenF.add(o.fen); next.push({ fen: o.fen, n: h.n + 1, pen: h.pen + (o.quiet ? 1 : 0) }); }
      if (!next.length) break;
      hyps = next.sort((x, y) => x.pen - y.pen).slice(0, 64);
      ply++; j++;
    }
    return best();
  };
  const choose = (node) => {
    if (!parsed.wild) return parsed.san;
    const legal = options(node.fen, parsed);
    if (!legal.length) return null;
    const v = votes.get(parsed.wild) || {};
    let pick = legal[0];
    if (legal.length > 1) {
      let bestScore = -1;
      for (const o of legal) {
        const fl = follow(o.fen, idx + 1, node.ply + 1);
        const sc = fl * 100 + (v[o.san[0]] || 0) - (o.quiet ? 500 : 0);
        if (sc > bestScore) { bestScore = sc; pick = o; }
      }
    } else { v[pick.san[0]] = (v[pick.san[0]] || 0) + 1; votes.set(parsed.wild, v); }
    return pick.san;
  };
  const tryPlay = (node) => {
    if (!node) return null;
    const san = choose(node);
    return san ? T.playSan(g.tree, node, san) : null;
  };

  let idx = 0;
  for (let i = 0; i < toks.length; i++) {
    idx = i;
    const { w, page } = toks[i];
    if (w === '(' || w === '[') { depth++; lastWasMove = false; continue; }
    if (w === ')' || w === ']') { depth = Math.max(0, depth - 1); lastWasMove = false; continue; }
    const num = w.match(NUM_RE);
    if (num) { pendingNum = { n: +num[1], black: num[2] !== '.', nl: toks[i].nl }; continue; }
    if (RESULT_RE.test(w) && g && lastWasMove) {
      g.tree.headers.Result = w.replace('½-½', '1/2-1/2');
      flushText(cursor);
      lastWasMove = false; pendingNum = null;
      if (split && depth === 0) g = null;
      continue;
    }
    if (lastWasMove && cursor && (POS_NAG[w] || MOVE_NAG[w])) {
      const nag = POS_NAG[w] || MOVE_NAG[w];
      if (!cursor.nags.includes(nag)) cursor.nags.push(nag);
      continue;
    }
    const { core, nag } = splitSuffix(w);
    parsed = core && (pendingNum || lastWasMove) ? toSan(core, map) : null;
    if (!parsed) {
      if (pendingNum) text.push(pendingNum.n + (pendingNum.black ? '...' : '.'));
      pendingNum = null;
      text.push(w);
      lastWasMove = false;
      continue;
    }
    const target = pendingNum ? (pendingNum.n - 1) * 2 + (pendingNum.black ? 1 : 0) : cursor ? cursor.ply : -1;
    let child = null;
    let from = null;
    const newGameWanted = target === 0 && depth === 0 && (!g || (split && pendingNum && cursor && cursor.ply > 0));
    if (g && !newGameWanted) {
      if (cursor.ply === target) { child = tryPlay(cursor); from = cursor; }
      if (!child) {
        // a variation: find the position with this move number, first along the current line, then the main line
        const cands = [];
        const main = T.mainline(g.tree).filter((n) => n.ply === target);
        if (pendingNum && pendingNum.nl) cands.push(...main); // a move number opening a line usually returns to the main line
        for (let n = cursor; n; n = n.parent) if (n.ply === target && !cands.includes(n)) cands.push(n);
        for (const n of main) if (!cands.includes(n)) cands.push(n);
        for (const n of cands) { child = tryPlay(n); if (child) { from = n; break; } }
      }
    }
    if (!child && target === 0 && (newGameWanted || !g)) {
      const prev = g;
      const keep = text;
      startGame(page);
      child = tryPlay(cursor);
      if (!child) { games.pop(); g = prev; text = keep; }
      else from = g.tree.root;
    }
    if (!child) {
      if (parsed.wild) unknown.set(parsed.wild, (unknown.get(parsed.wild) || 0) + 1);
    if (pendingNum && target > 0 && !g) fragments.push({ page, text: `${pendingNum.n}${pendingNum.black ? '...' : '.'} ${core}` });
      if (pendingNum) text.push(pendingNum.n + (pendingNum.black ? '...' : '.'));
      text.push(w);
      pendingNum = null;
      lastWasMove = false;
      continue;
    }
    flushText(cursor === from || !from ? from : cursor);
    if (nag && !child.nags.includes(nag)) child.nags.push(nag);
    cursor = child;
    g.moves++;
    g.lastPage = page;
    total++;
    pendingNum = null;
    lastWasMove = true;
  }
  if (g) flushText(cursor);
  // keep only real games, not stray single moves
  const real = games.filter((x) => x.moves >= 4);
  for (const [c, v] of votes) unknown.set(c, (unknown.get(c) || 0) + Object.values(v).reduce((a, b) => a + b, 0));
  const guess = (c) => { const v = votes.get(c) || {}; const k = Object.keys(v).sort((a, b) => v[b] - v[a]); return k.length === 1 ? k[0] : k.length ? 'mixed' : ''; };
  // fragments: one entry per page
  const seen = new Set();
  const frag = fragments.filter((f) => !seen.has(f.page) && seen.add(f.page));
  return { games: real, moves: real.reduce((a, x) => a + x.moves, 0), fragments: frag, unknown: [...unknown].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, n]) => [c, n, guess(c)]), lang: opts.lang };
}
