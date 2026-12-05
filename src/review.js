// Game review: win-chance model and move classification (same scale Lichess uses).

export function winPct(ev) {
  if (!ev) return 50;
  if (ev.mate !== undefined) return ev.mate > 0 ? 100 : ev.mate < 0 ? 0 : 50;
  const cp = Math.max(-1000, Math.min(1000, ev.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function evalText(ev) {
  if (!ev) return '';
  if (ev.mate !== undefined) return ev.mate === 0 ? '#' : (ev.mate > 0 ? '#' : '#-') + Math.abs(ev.mate);
  const p = ev.cp / 100;
  return (p > 0 ? '+' : '') + p.toFixed(Math.abs(p) >= 10 ? 0 : 1);
}

import { parseFen } from 'chessops/fen';
import { Chess } from 'chessops/chess';
import { parseUci, opposite } from 'chessops/util';

export const KINDS = {
  brilliant: { nag: 3, label: 'Brilliant', sym: '!!', color: '#1baca6' },
  great: { nag: 1, label: 'Great', sym: '!', color: '#5c8bb0' },
  book: { label: 'Book', sym: 'book', color: '#a88b6a' },
  best: { label: 'Best', sym: 'star', color: '#81b64c' },
  excellent: { label: 'Excellent', sym: 'thumb', color: '#96bc4b' },
  good: { label: 'Good', sym: 'check', color: '#93b07a' },
  inaccuracy: { nag: 6, label: 'Inaccuracy', sym: '?!', color: '#e6b829', min: 5 },
  mistake: { nag: 2, label: 'Mistake', sym: '?', color: '#f0913e', min: 10 },
  miss: { nag: 2, label: 'Miss', sym: 'x', color: '#ee6b55' },
  blunder: { nag: 4, label: 'Blunder', sym: '??', color: '#e2412d', min: 15 },
};
// the look of a move annotation added by hand (!, ?, !!, ??, !?, ?!), using the review's colours
const NAG_KIND = { 1: 'great', 2: 'mistake', 3: 'brilliant', 4: 'blunder', 6: 'inaccuracy' };
const INTERESTING = { label: 'Interesting', sym: '!?', color: '#d36fb0' };
export function nagBadgeSvg(nag) {
  if (nag === 5) return badgeSvg(null, INTERESTING);
  return NAG_KIND[nag] ? badgeSvg(NAG_KIND[nag]) : '';
}
export const ORDER = Object.keys(KINDS);
export const GOOD = ['brilliant', 'great'];
export const BAD = ['inaccuracy', 'mistake', 'miss', 'blunder'];
/** kinds worth pointing out in the move list and on the graph */
export const MARKED = [...GOOD, ...BAD];

/** A round badge for a kind, drawn in a 100×100 box (for SVG). */
export function badgeSvg(kind, style) {
  const k = style || KINDS[kind];
  const W = 'fill="#fff"';
  const glyph = {
    book: `<path ${W} d="M27 32c8-3 16-3 23 2v38c-7-5-15-5-23-2zM73 32c-8-3-16-3-23 2v38c7-5 15-5 23-2z"/>`,
    star: `<path ${W} d="M50 22l8.2 17.6 19.3 2.3-14.2 13.2 3.8 19.1L50 64.6 32.9 74.2l3.8-19.1-14.2-13.2 19.3-2.3z"/>`,
    thumb: `<path ${W} d="M30 48h10v28H30zM45 76V48l10-20c4 0 7 3 6 8l-3 10h14c4 0 7 4 6 8l-4 17c-1 3-3 5-6 5z"/>`,
    check: `<path fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" d="M30 51l13 13 27-28"/>`,
    x: `<path fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" d="M35 35l30 30M65 35L35 65"/>`,
  }[k.sym];
  const text = glyph || `<text x="50" y="${k.sym.length > 1 ? 64 : 67}" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-weight="900" font-size="${k.sym.length > 1 ? 44 : 52}" ${W}>${k.sym}</text>`;
  return `<circle cx="50" cy="50" r="46" fill="${k.color}" stroke="#fff" stroke-width="6"/>${text}`;
}

const VAL = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
/** Does the move give up material on purpose (a piece left where it can be taken for less)? */
export function isSacrifice(fen, uci) {
  try {
    const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
    const mv = parseUci(uci);
    if (!mv || !('from' in mv)) return false;
    const me = pos.turn;
    const captured = pos.board.get(mv.to);
    const after = pos.clone();
    after.play(mv);
    const piece = after.board.get(mv.to);
    if (!piece || piece.role === 'pawn' || piece.role === 'king') return false;
    const moved = VAL[piece.role], got = captured ? VAL[captured.role] : 0;
    const occ = after.board.occupied;
    const att = [...after.kingAttackers(mv.to, opposite(me), occ)].map((sq) => VAL[after.board.get(sq).role]);
    if (!att.length) return false;
    const def = after.kingAttackers(mv.to, me, occ.without(mv.to)).nonEmpty();
    const least = Math.min(...att);
    if (least >= 100 && def) return false; // only the king could take, and it is defended
    const lost = def ? moved - least - got : moved - got;
    return lost >= 2;
  } catch (e) { return false; }
}

/** Classify the move that led to `node` (needs parent.eval and node.eval). inBook: the move is still opening theory. */
export function classify(node, inBook = false) {
  const before = node.parent && node.parent.eval;
  const after = node.eval;
  if (!before || !after) return null;
  const white = node.ply % 2 === 1; // ply after the move is odd => White moved
  const wb = white ? winPct(before) : 100 - winPct(before);
  const wa = white ? winPct(after) : 100 - winPct(after);
  const loss = Math.max(0, wb - wa);
  const acc = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
  const isBest = !!(before.best && before.best === node.uci);
  const res = (kind) => ({ kind, loss, acc, white, best: before.best || null });
  if (inBook && loss < KINDS.inaccuracy.min) return res('book');
  let kind = null;
  if (loss >= KINDS.blunder.min) kind = 'blunder';
  else if (loss >= KINDS.mistake.min) kind = 'mistake';
  else if (loss >= KINDS.inaccuracy.min) kind = 'inaccuracy';
  if (kind && isBest) kind = null;
  // Still clearly winning after the move: not worth calling it a mistake.
  if (kind && wa >= 90) kind = null;
  else if (kind && wa >= 75 && kind !== 'inaccuracy') kind = 'inaccuracy';
  if (kind) {
    // Miss: you had the upper hand (or the opponent had just erred) and let it slip, without losing the game
    const gp = node.parent.parent && node.parent.parent.eval;
    const theirLoss = gp ? Math.max(0, (white ? winPct(before) - winPct(gp) : winPct(gp) - winPct(before))) : 0;
    if (kind !== 'inaccuracy' && wa >= 35 && (wb >= 70 || theirLoss >= 10)) kind = 'miss';
    else if (kind === 'inaccuracy' && theirLoss >= 10 && loss >= 8 && wa >= 35) kind = 'miss';
    return res(kind);
  }
  const top = isBest || loss < 2;
  const prev = node.parent;
  const recapture = prev && prev.uci && prev.parent && prev.uci.slice(2, 4) === node.uci.slice(2, 4) && /x/.test(prev.san || '');
  // Brilliant: a real sacrifice that is (near) the best move and does not leave you worse
  if (top && wa >= 50 && wb < 97 && node.parent.fen && isSacrifice(node.parent.fen, node.uci)) return res('brilliant');
  // Great: the only good move: every other move would have lost a lot
  if (top && before.second && !recapture) {
    const w2 = white ? winPct(before.second) : 100 - winPct(before.second);
    if (wb - w2 >= 20 && wa >= 25 && wa <= 97) return res('great');
  }
  if (isBest || loss < 1) return res('best');
  if (loss < 2.5) return res('excellent');
  return res('good');
}

export function summarize(nodes) {
  const side = () => ({ ...Object.fromEntries(ORDER.map((k) => [k, 0])), accSum: 0, n: 0 });
  const s = { white: side(), black: side() };
  for (const n of nodes) {
    if (!n.review) continue;
    const x = n.review.white ? s.white : s.black;
    if (n.review.kind) x[n.review.kind]++;
    x.accSum += n.review.acc;
    x.n++;
  }
  for (const k of ['white', 'black']) s[k].accuracy = s[k].n ? Math.round((10 * s[k].accSum) / s[k].n) / 10 : null;
  return s;
}
