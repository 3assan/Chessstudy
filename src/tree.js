// Game tree: positions, moves, variations, comments and NAGs.
// Uses chessops (GPL-3.0) for move legality, SAN and PGN parsing.
import { Chess, parseUci, makeSquare, parseSquare } from 'chessops';
import { normalizeMove, castlingSide } from 'chessops/chess';
import { parseFen, makeFen, INITIAL_FEN } from 'chessops/fen';
import { parsePgn, startingPosition, parseComment, makeComment } from 'chessops/pgn';
import { parseSan, makeSanAndPlay, makeSan } from 'chessops/san';

export { INITIAL_FEN };
let uid = 0;
let idPrefix = 'n';
/** Node ids made in a worker must not clash with the page's own. */
export function setIdPrefix(p) { idPrefix = p; }
const nid = () => idPrefix + (++uid).toString(36);

export const NAG_SYMBOLS = {
  1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!', 7: '□', 10: '=', 13: '∞',
  14: '⩲', 15: '⩱', 16: '±', 17: '∓', 18: '+−', 19: '−+', 22: '⨀', 32: '⟳', 36: '→', 40: '↑', 132: '⇆', 146: 'N'
};
export const MOVE_NAGS = [1, 2, 3, 4, 5, 6];
export const POS_NAGS = [10, 13, 14, 15, 16, 17, 18, 19];

const posCache = new Map();
export function posFromFen(fen) {
  let p = posCache.get(fen);
  if (!p) {
    p = Chess.fromSetup(parseFen(fen.trim()).unwrap()).unwrap();
    if (posCache.size > 20000) posCache.clear();
    posCache.set(fen, p);
  }
  return p.clone();
}
export const posOf = (node) => posFromFen(node.fen);
const plyOf = (pos) => (pos.fullmoves - 1) * 2 + (pos.turn === 'black' ? 1 : 0);

function mkNode(fen, ply, extra = {}) {
  return { id: nid(), fen, ply, san: null, uci: null, comment: '', nags: [], shapes: [], children: [], parent: null, eval: null, review: null, ...extra };
}

export function newTree(fen = INITIAL_FEN, headers = {}) {
  const pos = posFromFen(fen);
  const root = mkNode(makeFen(pos.toSetup()), plyOf(pos));
  const tree = { root, headers: { Event: '?', Site: '?', Date: '????.??.??', Round: '?', White: '?', Black: '?', Result: '*', ...headers }, index: new Map() };
  tree.index.set(root.id, root);
  if (root.fen !== INITIAL_FEN) { tree.headers.FEN = root.fen; tree.headers.SetUp = '1'; }
  return tree;
}

// Standard UCI (e1g1 for castling), which engines and boards expect.
function standardUci(pos, move) {
  const side = castlingSide(pos, move);
  if (side) {
    const rank = pos.turn === 'white' ? '1' : '8';
    return makeSquare(move.from) + (side === 'h' ? 'g' : 'c') + rank;
  }
  return makeSquare(move.from) + makeSquare(move.to) + (move.promotion ? { queen: 'q', rook: 'r', bishop: 'b', knight: 'n', king: 'k' }[move.promotion] : '');
}

function addChild(tree, parent, pos, move) {
  const uci = standardUci(pos, move);
  const existing = parent.children.find((c) => c.uci === uci);
  if (existing) return existing;
  const san = makeSanAndPlay(pos, move);
  const child = mkNode(makeFen(pos.toSetup()), parent.ply + 1, { san, uci, parent });
  parent.children.push(child);
  tree.index.set(child.id, child);
  return child;
}

/** Play a UCI move from node; returns the (new or existing) child, or null if illegal. */
export function playUci(tree, node, uci) {
  const pos = posOf(node);
  const raw = parseUci(uci);
  if (!raw) return null;
  const move = normalizeMove(pos, raw);
  if (!pos.isLegal(move)) return null;
  return addChild(tree, node, pos, move);
}

/** Play a SAN move from node; returns the (new or existing) child, or null if illegal. */
export function playSan(tree, node, san) {
  const pos = posOf(node);
  const move = parseSan(pos, san);
  if (!move) return null;
  return addChild(tree, node, pos, move);
}

/** Board placement part of a FEN. */
export const placementOf = (fen) => fen.split(' ')[0];

/** Count squares that differ between two FEN placements. */
export function placementDiff(a, b) {
  const ex = (p) => p.split('/').map((r) => r.replace(/\d/g, (d) => '.'.repeat(+d))).join('');
  const x = ex(a), y = ex(b);
  if (x.length !== 64 || y.length !== 64) return 64;
  let n = 0;
  for (let i = 0; i < 64; i++) if (x[i] !== y[i]) n++;
  return n;
}

/** A legal FEN for a diagram's placement, or null. Castling rights are guessed from where kings and rooks stand. */
export function fenFromPlacement(placement, side = 'w', moveNo = 1) {
  const ex = placement.split('/').map((r) => r.replace(/\d/g, (d) => '.'.repeat(+d)));
  if (ex.length !== 8) return null;
  const at = (sq) => ex[8 - +sq[1]]['abcdefgh'.indexOf(sq[0])];
  let castle = '';
  if (at('e1') === 'K') { if (at('h1') === 'R') castle += 'K'; if (at('a1') === 'R') castle += 'Q'; }
  if (at('e8') === 'k') { if (at('h8') === 'r') castle += 'k'; if (at('a8') === 'r') castle += 'q'; }
  const fen = `${placement} ${side} ${castle || '-'} - 0 ${Math.max(1, moveNo)}`;
  try { posFromFen(fen); return fen; } catch (e) { return null; }
}

/** Play SAN on a FEN; returns { fen, check, mate } or null. */
export function sanPlayFen(fen, san) {
  const pos = posFromFen(fen);
  const m = parseSan(pos, san);
  if (!m) return null;
  const canon = makeSan(pos, m);
  pos.play(m);
  return { fen: makeFen(pos.toSetup()), check: pos.isCheck(), mate: pos.isCheckmate(), san: canon };
}

/** True if the SAN move is legal from node. */
export const canPlaySan = (node, san) => !!parseSan(posOf(node), san);

/** Convert a UCI line from a position into SAN strings. */
export function uciLineToSan(fen, ucis, max = 14) {
  const pos = posFromFen(fen);
  const out = [];
  for (const u of ucis.slice(0, max)) {
    const raw = parseUci(u);
    if (!raw) break;
    const move = normalizeMove(pos, raw);
    if (!pos.isLegal(move)) break;
    out.push({ uci: u, san: makeSanAndPlay(pos, move), ply: plyOf(pos) });
  }
  return out;
}
export function sanOf(fen, uci) {
  const pos = posFromFen(fen);
  const raw = parseUci(uci);
  if (!raw) return uci;
  const m = normalizeMove(pos, raw);
  return pos.isLegal(m) ? makeSan(pos, m) : uci;
}

function readComment(node, raw) {
  const c = parseComment(raw);
  // drop broken engine tags left in the text by an older version ([%eval #undefined,15])
  const txt = c.text.replace(/\[%(?:eval|clk|emt)[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (txt) node.comment = (node.comment ? node.comment + ' ' : '') + txt;
  for (const s of c.shapes) node.shapes.push({ orig: makeSquare(s.from), dest: s.from === s.to ? undefined : makeSquare(s.to), brush: s.color });
  if (c.evaluation) {
    const e = c.evaluation;
    node.eval = 'mate' in e ? { mate: e.mate, depth: e.depth || 0 } : { cp: Math.round(e.pawns * 100), depth: e.depth || 0 };
  }
}

/** Parse a PGN text that may contain many games. Returns trees; skips games that fail. */
export function parseGames(text) {
  const games = parsePgn(text);
  const trees = [];
  for (const g of games) {
    let pos;
    const res = startingPosition(g.headers);
    if (res.isErr) continue;
    pos = res.value;
    const headers = Object.fromEntries(g.headers);
    const tree = newTree(makeFen(pos.toSetup()), headers);
    for (const c of g.comments || []) readComment(tree.root, c);
    const walkIn = (tnode, pnode) => {
      for (const child of pnode.children) {
        const p = posOf(tnode);
        const move = parseSan(p, child.data.san);
        if (!move) continue; // illegal or unreadable move: drop that branch
        const n = addChild(tree, tnode, p, move);
        for (const c of child.data.startingComments || []) readComment(n, c);
        for (const c of child.data.comments || []) readComment(n, c);
        for (const nag of child.data.nags || []) if (!n.nags.includes(nag)) n.nags.push(nag);
        walkIn(n, child);
      }
    };
    walkIn(tree.root, g.moves);
    if (tree.root.children.length || g.headers.size) trees.push(tree);
  }
  return trees;
}

export function mainline(tree) {
  const out = [tree.root];
  let n = tree.root;
  while (n.children.length) { n = n.children[0]; out.push(n); }
  return out;
}
export function pathTo(node) {
  const p = [];
  for (let n = node; n; n = n.parent) p.unshift(n);
  return p;
}
export function isOnMainline(node) {
  for (let n = node; n.parent; n = n.parent) if (n.parent.children[0] !== n) return false;
  return true;
}
export function removeNode(tree, node) {
  if (!node.parent) return;
  const drop = (n) => { tree.index.delete(n.id); n.children.forEach(drop); };
  drop(node);
  node.parent.children = node.parent.children.filter((c) => c !== node);
}
export function promote(node) {
  for (let n = node; n.parent; n = n.parent) {
    const sib = n.parent.children;
    const i = sib.indexOf(n);
    if (i > 0) { sib.splice(i, 1); sib.unshift(n); }
  }
}

export function moveNumber(node, force) {
  const moverPly = node.ply - 1;
  const num = Math.floor(moverPly / 2) + 1;
  if (moverPly % 2 === 0) return num + '. ';
  return force ? num + '… ' : '';
}

// ---------- PGN export ----------
const esc = (s) => s.replace(/[{}]/g, '').replace(/\[%(?:eval|clk|emt)[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
function commentFor(node, withEvals) {
  const shapes = node.shapes.filter((s) => ['green', 'red', 'yellow', 'blue'].includes(s.brush)).map((s) => ({ color: s.brush, from: parseSquare(s.orig), to: parseSquare(s.dest || s.orig) }));
  let evaluation;
  const ev = node.eval;
  if (withEvals && ev && Number.isFinite(ev.depth)) {
    if (Number.isFinite(ev.mate) && ev.mate !== 0) evaluation = { mate: ev.mate, depth: ev.depth };
    else if (Number.isFinite(ev.cp)) evaluation = { pawns: ev.cp / 100, depth: ev.depth };
  }
  const s = makeComment({ text: esc(node.comment || ''), shapes, evaluation });
  return s.trim() ? `{ ${s.trim()} }` : '';
}
function moveTok(node, force, withEvals) {
  let t = (moveNumber(node, force).replace('… ', '... ').trim() + '\u00a0' + node.san).replace(/^\u00a0/, '');
  for (const nag of node.nags) t += '\u00a0$' + nag;
  const c = commentFor(node, withEvals);
  return { t: c ? t + ' ' + c : t, commented: !!c };
}
function line(node, force, withEvals, out) {
  let n = node;
  let needNum = force;
  while (n.children.length) {
    const [main, ...vars] = n.children;
    const m = moveTok(main, needNum, withEvals);
    out.push(m.t);
    needNum = m.commented;
    for (const v of vars) {
      const sub = [];
      const vm = moveTok(v, true, withEvals);
      sub.push(vm.t);
      line(v, vm.commented, withEvals, sub);
      out.push('(' + sub.join(' ') + ')');
      needNum = true;
    }
    n = main;
  }
}
const HEADER_ORDER = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result'];
export function toPgn(tree, { evals = true } = {}) {
  const h = { ...tree.headers };
  if (tree.root.fen !== INITIAL_FEN) { h.FEN = tree.root.fen; h.SetUp = '1'; } else { delete h.FEN; delete h.SetUp; }
  const keys = [...HEADER_ORDER, ...Object.keys(h).filter((k) => !HEADER_ORDER.includes(k))];
  const head = keys.map((k) => `[${k} "${String(h[k] ?? '?').replace(/["\\]/g, '')}"]`).join('\n');
  const toks = [];
  const rc = commentFor(tree.root, false);
  if (rc) toks.push(rc);
  line(tree.root, true, evals, toks);
  toks.push(h.Result || '*');
  // wrap to 80 columns
  const lines = [];
  let cur = '';
  for (const w of toks.join(' ').split(' ')) {
    if ((cur + ' ' + w).length > 80 && cur) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) lines.push(cur);
  return head + '\n\n' + lines.join('\n').replace(/\u00a0/g, ' ') + '\n';
}
