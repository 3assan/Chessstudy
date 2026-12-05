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
    .replace(/­/g, '-')
    .replace(/[‒–—−]/g, '-')
    .replace(/(\d)-{2,}(\d)/g, '$1-$2') // "1--0" from scanned text
    .replace(/[•·]/g, '.')
    .replace(/…/g, '...')
    .replace(/\.(?:\s*\.){2}/g, '...') // ". . ." -> "..."
    .replace(/×/g, 'x')
    .replace(/\b[0O]-[0O]-[0O]\b/g, 'O-O-O').replace(/\b[0O]-[0O]\b/g, 'O-O')
    .replace(/†/g, '+').replace(/‡/g, '#')
    .replace(/([a-h][18])\(([QRBNDTLSFCA])\)/g, '$1=$2')
    // move numbers broken up by a scan's text layer: "1 6 . . .", "l 7.", "2 l ..."
    .replace(/(^|[\s([])([0-9lI](?: ?[0-9lIOS]){0,2}) ?(?=\.)/g, (m, pre, num) => (/\d/.test(num) || / /.test(num) ? pre + num.replace(/ /g, '').replace(/[lI]/g, '1').replace(/O/g, '0').replace(/S/g, '5') : m))
    .replace(/(\d)\.\.(?=[^\s.])/g, '$1. .') // "12..ie2": the second dot belongs to a misread piece
    .replace(/(\d{1,3})(\.{1,3})(?=[^\s.])/g, "$1$2 ") // "12.Rxd7" -> "12. Rxd7"
    .replace(/([()[\]])/g, ' $1 ');
}

// Characters a scan's text layer puts where a rank digit should be.
const RANK_FUZZ = { l: ['1'], I: ['1'], i: ['1'], '|': ['1'], '!': ['1'], Z: ['2'], z: ['2'], S: ['5', '8'], s: ['5', '8'], B: ['8'], G: ['6'], b: ['6'], q: ['9'] };
/**
 * Read a move from scanned text, where the piece symbol is often garbage ("j:!", "lLi", "W'"),
 * digits are misread and the check sign became "t". Returns candidate SANs, with '*' for an unknown piece.
 */
function noisySans(core) {
  let s = core.replace(/['’`"]/g, '');
  let check = '';
  const ck = s.match(/^(.*[a-h][1-8lISsZzBG|!])(t|\+|#|tt)$/);
  if (ck) { s = ck[1]; check = ck[2] === '#' ? '#' : '+'; }
  let m = s.match(/^(.*?)([a-h]?)(x?)([a-h])([1-8lIi|!ZzSsBGbq])$/);
  if (!m) {
    // the file letter itself is misread ("�ks" for Rc8): any file, decided by legality and look-ahead
    const f = s.match(/^(.+?)(x?)[^a-h\s\d]([1-8SsBlI])$/);
    if (!f || f[1].length > 4) return [];
    const rs = /[1-8]/.test(f[3]) ? [f[3]] : RANK_FUZZ[f[3]] || [];
    return rs.map((r) => '*' + f[2] + '?' + r + check);
  }
  const [, pre, dis, cap, file, rk] = m;
  const ranks = /[1-8]/.test(rk) ? [rk] : RANK_FUZZ[rk] || [];
  if (!ranks.length) return [];
  const out = [];
  for (const r of ranks) {
    const sq = file + r;
    if (!pre && !dis) out.push(sq + check);
    else if (!pre && dis) out.push(dis + 'x' + sq + check, '*' + dis + 'x' + sq + check, '*' + sq + check);
    else if (/^[KQRBN]$/.test(pre)) out.push(pre + dis + cap + sq + check);
    else if (/^[a-h]$/.test(pre) && !dis) out.push(pre + 'x' + sq + check, '*' + cap + sq + check, '*' + pre + sq + check);
    else { out.push('*' + dis + cap + sq + check); if (dis) out.push('*' + cap + sq + check); }
  }
  return out;
}

function tokenize(pages) {
  const toks = [];
  for (const p of pages) {
    const lines = p.text.replace(/([a-z])-\n([a-z])/g, '$1$2').split('\n');
    for (const line of lines) {
      let first = true;
      if (/^⟦D\d+⟧/.test(line.trim())) { for (const m of line.trim().split(/\s+/)) toks.push({ w: m, page: p.page, nl: true, diag: true }); continue; }
      for (const w of normaliseText(line).split(/\s+/)) if (w) { toks.push({ w, page: p.page, nl: first }); first = false; }
    }
  }
  return toks;
}

function splitSuffix(w) {
  // move, then ! ? marks, then an evaluation sign glued on ("Qg6!+-", "Rd1±"), then punctuation
  const m = w.match(/^(.*?)([!?]{1,2})?(\+-|-\+|\+=|=\+|\+\/-|-\/\+|[±∓⩲⩱=∞]|(?<=[!?])\+)?([,;:.]*)$/);
  return { core: m[1], nag: m[2] ? MOVE_NAG[m[2]] : 0, pos: m[3] ? POS_NAG[m[3] === '+' ? '+-' : m[3]] || 0 : 0 };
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
  const tail = text.slice(-400).replace(/ ?\n/g, '\n').replace(/\b([12]) ?(\d) ?(\d) ?(\d)\b/g, '$1$2$3$4');
  const NAME = "[A-Z][A-Za-z.'À-ſ]+(?: [A-Z][A-Za-z.'À-ſ]+){0,2}";
  const re = new RegExp(`(${NAME})[ ]+-[ ]+(${NAME})(,?\\s+(?:[A-Z][A-Za-zÀ-ſ-]+\\s+)?(1[5-9]\\d\\d|20[0-4]\\d))?`, 'g');
  let m, last = null;
  while ((m = re.exec(tail))) last = m;
  if (last) {
    h.White = last[1];
    let black = last[2];
    const yearAfter = tail.slice(last.index + last[0].length - (last[3] || '').length).match(/^,?\s+(?:([A-Z][A-Za-zÀ-ſ-]+)\s+)?(1[5-9]\d\d|20[0-4]\d)/);
    const words = black.split(' ');
    if (yearAfter && !yearAfter[1] && words.length > 1 && !/,/.test(tail.slice(last.index, last.index + last[0].length))) { h.Site = words.pop(); black = words.join(' '); }
    else if (yearAfter && yearAfter[1]) h.Site = yearAfter[1];
    h.Black = black;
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
    // pick the language on a sample of the pages, then read everything in that language
    const sample = pages.length > 40 ? pages.filter((_, i) => i % Math.ceil(pages.length / 40) === 0) : pages;
    let best = null;
    for (const lang of Object.keys(LANGS)) {
      const r = readPass(sample, { ...opts, lang });
      r.score = r.moves - r.noisy * 0.6; // a reading that needs fewer guesses is more likely the book's language
      if (!best || r.score > best.score) best = { lang, score: r.score };
    }
    return parseBook(pages, { ...opts, lang: best.lang });
  }
  // Two passes: the first learns how this book's text layer writes each piece (from moves only one
  // piece could make); the second reads with that knowledge.
  const first = readPass(pages, opts);
  const priors = {};
  for (const [key, v] of first.votes) {
    const tot = Object.values(v).reduce((a, b) => a + b, 0);
    const [piece, n] = Object.entries(v).sort((a, b) => b[1] - a[1])[0];
    if (tot >= 3 && n / tot >= 0.75) priors[key] = { piece, strict: tot >= 6 && n / tot >= 0.9 };
  }
  const r = readPass(pages, { ...opts, priors });
  r.priors = priors;
  return r;
}

function readPass(pages, opts) {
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
  let noisyMoves = 0;
  let lost = false; // a printed move could not be placed: the notes that follow are about another position

  const flushText = (node) => {
    const t = text.join(' ').replace(/\n/g, '')
      .replace(/(?:\b[a-h]\b\s*){3,}/g, ' ').replace(/(?:\b[1-8]\b\s*){5,}/g, ' ') // a diagram's coordinates
      .replace(/\s+/g, ' ').replace(/\s+([,.;:!?)])/g, '$1').trim();
    text = [];
    if (!t || !node || lost) return t; // notes after a move that could not be placed belong to no position we know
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
    const out = [];
    const seen = new Set();
    for (const pat of p.cands) {
      const wild = pat[0] === '*';
      const pats = pat.includes('?') ? 'abcdefgh'.split('').map((f) => pat.replace('?', f)) : [pat];
      for (const c of pats.flatMap((pp) => (wild ? PIECES.map((x) => x + pp.slice(1)) : [pp]))) {
        const r = T.sanPlayFen(fen, c);
        if (!r || seen.has(r.fen)) continue;
        if (/#$/.test(c) && !r.mate) continue;
        if (/\+$/.test(c) && !r.check) continue;
        // a printed file or rank (Nbd7) means two such pieces could go there: it must be needed
        if (wild && c.replace(/[+#]$/, '').replace('x', '').length > r.san.replace(/[+#]$/, '').replace('x', '').length) continue;
        seen.add(r.fen);
        out.push({ san: c, fen: r.fen, quiet: !/[+#]$/.test(c) && r.check });
      }
    }
    const prior = p.wild && opts.priors && opts.priors[p.wild];
    if (prior) {
      const f = out.filter((o) => o.san[0] === prior.piece);
      if (f.length || prior.strict) return f; // a symbol this book always uses for one piece
    }
    return out;
  };
  // read token j as a move: clean notation first, then a scan's misread notation (joining split tokens)
  // the garbage a scan makes of one piece symbol is consistent through a book ("lLi" = knight): learn it
  const scanPrefix = (x) => x.replace(/['’`".]/g, '').replace(/x?[a-h]?[a-h][1-8lIi|!ZzSsBGbq](t|\+|#)?$/, '').slice(0, 4);
  const moveLike = (j) => j >= toks.length || NUM_RE.test(toks[j].w) || /^[()[\]]$/.test(toks[j].w) || RESULT_RE.test(toks[j].w) || POS_NAG[toks[j].w] || MOVE_NAG[toks[j].w] || !!toSan(splitSuffix(toks[j].w).core, map) || /[^A-Za-z,.;:!?]/.test(toks[j].w);
  const readTok = (j, numbered) => {
    const core = splitSuffix(toks[j].w).core;
    if (!core) return null;
    const p = toSan(core, map);
    if (p) return { cands: [p.wild ? '*' + p.san : p.san], wild: p.wild || '', used: 1 };
    let joined = core;
    for (let k = 0; k < 3 && j + k < toks.length; k++) {
      if (k > 0) {
        const nx = toks[j + k].w;
        if (nx.length > 4 || NUM_RE.test(nx) || toks[j + k].nl || /^[()[\]]$/.test(nx)) break;
        joined += splitSuffix(nx).core;
      }
      const c = noisySans(joined);
      // a plain word after a move is usually the start of the notes, unless more notation follows
      if (c.length && /^[A-Za-z]+$/.test(joined) && !numbered && !moveLike(j + k + 1)) return null;
      if (c.length) return { cands: c, wild: c.some((x) => x[0] === '*') ? 'scan:' + scanPrefix(joined) : '', used: k + 1, noisy: true };
    }
    return null;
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
      const p2 = afterMove ? readTok(j, j > 0 && NUM_RE.test(toks[j - 1].w)) : null;
      if (!p2) { if (RESULT_RE.test(t)) break; afterMove = false; j++; continue; }
      const next = [];
      const seenF = new Set();
      for (const h of hyps) for (const o of options(h.fen, p2)) if (!seenF.has(o.fen)) { seenF.add(o.fen); next.push({ fen: o.fen, n: h.n + 1, pen: h.pen + (o.quiet ? 1 : 0) }); }
      if (!next.length) break;
      hyps = next.sort((x, y) => x.pen - y.pen).slice(0, 200);
      ply++; j += p2.used;
    }
    return best();
  };
  const choose = (node) => {
    if (parsed.cands.length === 1 && parsed.cands[0][0] !== '*') return parsed.cands[0];
    const legal = options(node.fen, parsed);
    if (!legal.length) return null;
    const v = votes.get(parsed.wild) || {};
    let pick = legal[0];
    if (legal.length > 1) {
      let bestScore = -1;
      for (const o of legal) {
        const fl = follow(o.fen, idx + parsed.used, node.ply + 1);
        if (opts.debug && opts.debugScores) opts.debug(`  ply ${node.ply} ${o.san} follow=${fl} votes=${v[o.san[0]] || 0} key=${parsed.wild}`);
        const sc = fl * 100 + (v[o.san[0]] || 0) - (o.quiet ? 500 : 0);
        if (sc > bestScore) { bestScore = sc; pick = o; }
      }
    } else if (parsed.wild) { v[pick.san[0]] = (v[pick.san[0]] || 0) + 1; votes.set(parsed.wild, v); }
    return pick.san;
  };
  // the last move printed before token `at` (same page area): { cands, black, n } or null
  const lastMoveBefore = (at) => {
    let numJ = -1;
    for (let j = at - 1; j >= 0 && j > at - 80 && !toks[j].diag; j--) if (NUM_RE.test(toks[j].w)) { numJ = j; break; }
    if (numJ < 0) return null;
    const nm = toks[numJ].w.match(NUM_RE);
    let black = nm[2] !== '.';
    let n = +nm[1];
    let last = null;
    for (let k = numJ + 1; k < at; k++) {
      const r = readTok(k, k === numJ + 1);
      if (!r) { if (last) break; continue; }
      last = { cands: r.cands, black, n };
      if (black) n++;
      black = !black;
      k += r.used - 1;
    }
    return last;
  };
  // A diagram: either it shows the position the game has reached (fine), or a new line starts from it.
  const diagStats = { total: 0, inGame: 0, fragments: 0, unreadable: 0 };
  const onDiagram = (d, page, at) => {
    if (!d) return;
    diagStats.total++;
    if (g && cursor && T.placementDiff(T.placementOf(cursor.fen), d.placement) <= 2) {
      cursor.diagram = d.id; d.used = 'game'; diagStats.inGame++;
      return;
    }
    // Side to move and move number come from the next move number printed after the diagram. Some books
    // repeat the move the diagram already shows, so also try the other side and keep the reading
    // under which more of the following moves are legal.
    let side = 'w', moveNo = 1, numAt = -1;
    for (let j = at + 1; j < toks.length && j < at + 60 && !toks[j].diag; j++) {
      const nm = toks[j].w.match(NUM_RE);
      if (nm) { side = nm[2] === '.' ? 'w' : 'b'; moveNo = +nm[1]; numAt = j; break; }
    }
    const readings = [[side, moveNo], side === 'w' ? ['b', moveNo] : ['w', moveNo + 1]];
    let fen = null, bestScore = -1e9;
    // Books usually print a diagram right after a move and show the position after it. If the last move
    // printed before the diagram has its piece standing on its square in the diagram, trust that.
    const pm = lastMoveBefore(at);
    if (pm) {
      const ex = d.placement.split('/').map((r) => r.replace(/\d/g, (x) => '.'.repeat(+x))).join('');
      const fits = pm.cands.some((c) => {
        const m = c.replace(/[+#]$/, '').match(/([a-h])([1-8])(=?[QRBN])?$/);
        if (!m) return false;
        const pc = ex[(8 - +m[2]) * 8 + 'abcdefgh'.indexOf(m[1])];
        if (!pc || pc === '.') return false;
        if ((pc === pc.toUpperCase()) !== !pm.black) return false;
        if (/^O-O/.test(c)) return false;
        const role = m[3] ? m[3].slice(-1) : c[0] === '*' ? null : /^[KQRBN]/.test(c) ? c[0] : 'P';
        return !role || pc.toUpperCase() === role;
      });
      if (fits) {
        const f = T.fenFromPlacement(d.placement, pm.black ? 'w' : 'b', pm.black ? pm.n + 1 : pm.n);
        if (f) { fen = f; bestScore = 1e9; }
      }
    }
    for (const [sd, mn] of readings) {
      const f = T.fenFromPlacement(d.placement, sd, mn);
      if (!f) continue;
      const sc = numAt < 0 ? 0 : follow(f, numAt, (mn - 1) * 2 + (sd === "b" ? 1 : 0));
      if (opts.debug) opts.debug(`diagram ${d.id} reading ${sd} ${mn}: ${sc} ${f}`);
      if (sc > bestScore) { bestScore = sc; fen = f; }
    }
    if (!fen) { d.used = 'unreadable'; diagStats.unreadable++; return; }
    if (g && cursor) flushText(cursor);
    text = [];
    lost = false;
    const prev = g;
    const tree = T.newTree(fen, prev ? { White: prev.tree.headers.White, Black: prev.tree.headers.Black, Site: prev.tree.headers.Site, Date: prev.tree.headers.Date } : {});
    tree.headers.Event = `Diagram, page ${page}`;
    tree.root.diagram = d.id;
    text = [];
    g = { tree, firstPage: page, lastPage: page, moves: 0, fromDiagram: true, diagram: d.id };
    games.push(g);
    cursor = tree.root;
    lastWasMove = false;
    pendingNum = null;
    d.used = 'fragment';
    diagStats.fragments++;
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
    if (toks[i].diag) { onDiagram(opts.diagrams && opts.diagrams[+w.slice(2, -1)], page, i); continue; }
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
    parsed = core && (pendingNum || lastWasMove) ? readTok(i, !!pendingNum) : null;
    if (!parsed) {
      if (pendingNum) text.push(pendingNum.n + (pendingNum.black ? '...' : '.'));
      pendingNum = null;
      text.push(toks[i].nl ? '\n' + w : w);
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
      if (pendingNum && g && depth === 0 && !lost) { flushText(cursor); lost = true; }
      if (opts.debug && pendingNum && g) opts.debug(`p${page} cannot place ${pendingNum.n}${pendingNum.black ? '...' : '.'} ${w} [${parsed.cands.join(',')}] cursor ply ${cursor && cursor.ply} | ` + toks.slice(i + 1, i + 12).map((t) => t.w).join(' '));
    if (parsed.wild && !parsed.wild.startsWith('scan:')) unknown.set(parsed.wild, (unknown.get(parsed.wild) || 0) + 1);
    if (pendingNum && target > 0 && !g) fragments.push({ page, text: `${pendingNum.n}${pendingNum.black ? '...' : '.'} ${core}` });
      if (pendingNum) text.push(pendingNum.n + (pendingNum.black ? '...' : '.'));
      text.push(w);
      pendingNum = null;
      lastWasMove = false;
      continue;
    }
    if (lost) { text = []; lost = false; }
    flushText(cursor === from || !from ? from : cursor);
    i += parsed.used - 1;
    if (parsed.noisy) noisyMoves++;
    if (nag && !child.nags.includes(nag)) child.nags.push(nag);
    const posNag = splitSuffix(w).pos;
    if (posNag && !child.nags.includes(posNag)) child.nags.push(posNag);
    cursor = child;
    g.moves++;
    g.lastPage = page;
    total++;
    pendingNum = null;
    lastWasMove = true;
  }
  if (g) flushText(cursor);
  // keep only real games, not stray single moves
  const real = games.filter((x) => x.moves >= 4 || x.fromDiagram);
  for (const [c, v] of votes) if (!c.startsWith('scan:')) unknown.set(c, (unknown.get(c) || 0) + Object.values(v).reduce((a, b) => a + b, 0));
  const guess = (c) => { const v = votes.get(c) || {}; const k = Object.keys(v).sort((a, b) => v[b] - v[a]); return k.length === 1 ? k[0] : k.length ? 'mixed' : ''; };
  // fragments: one entry per page
  const seen = new Set();
  const frag = fragments.filter((f) => !seen.has(f.page) && seen.add(f.page));
  return { diagrams: diagStats, votes, games: real, noisy: noisyMoves, moves: real.reduce((a, x) => a + x.moves, 0), fragments: frag, unknown: [...unknown].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, n]) => [c, n, guess(c)]), lang: opts.lang };
}
