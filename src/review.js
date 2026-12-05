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
  brilliant: { nag: 3, label: 'Brilliant move', sym: '!!', color: '#1baca6' },
  great: { nag: 1, label: 'Great move', sym: '!', color: '#5b8bd4' },
  inaccuracy: { nag: 6, label: 'Inaccuracy', sym: '?!', color: '#d99a1e', min: 5 },
  mistake: { nag: 2, label: 'Mistake', sym: '?', color: '#e07a2c', min: 10 },
  blunder: { nag: 4, label: 'Blunder', sym: '??', color: '#e2572f', min: 15 },
};
export const GOOD = ['brilliant', 'great'];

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

/** Classify the move that led to `node` (needs parent.eval and node.eval). */
export function classify(node) {
  const before = node.parent && node.parent.eval;
  const after = node.eval;
  if (!before || !after) return null;
  const white = node.ply % 2 === 1; // ply after the move is odd => White moved
  const wb = white ? winPct(before) : 100 - winPct(before);
  const wa = white ? winPct(after) : 100 - winPct(after);
  const loss = Math.max(0, wb - wa);
  const acc = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
  let kind = null;
  if (loss >= KINDS.blunder.min) kind = 'blunder';
  else if (loss >= KINDS.mistake.min) kind = 'mistake';
  else if (loss >= KINDS.inaccuracy.min) kind = 'inaccuracy';
  if (kind && before.best && before.best === node.uci) kind = null;
  // Still clearly winning after the move: not worth calling it a mistake.
  if (kind && wa >= 90) kind = null;
  else if (kind && wa >= 75 && kind !== 'inaccuracy') kind = 'inaccuracy';
  if (!kind) {
    const top = (before.best && before.best === node.uci) || loss < 2;
    const prev = node.parent;
    const recapture = prev && prev.uci && prev.parent && prev.uci.slice(2, 4) === node.uci.slice(2, 4) && /x/.test(prev.san || '');
    // Brilliant: a real sacrifice that is (near) the best move and does not leave you worse
    if (top && wa >= 50 && wb < 97 && node.parent.fen && isSacrifice(node.parent.fen, node.uci)) kind = 'brilliant';
    // Great: the only good move: every other move would have lost a lot
    else if (top && before.second && !recapture) {
      const w2 = white ? winPct(before.second) : 100 - winPct(before.second);
      if (wb - w2 >= 20 && wa >= 25 && wa <= 97) kind = 'great';
    }
  }
  return { kind, loss, acc, white, best: before.best || null };
}

export function summarize(nodes) {
  const side = () => ({ brilliant: 0, great: 0, blunder: 0, mistake: 0, inaccuracy: 0, accSum: 0, n: 0 });
  const s = { white: side(), black: side() };
  for (const n of nodes) {
    if (!n.review) continue;
    const x = n.review.white ? s.white : s.black;
    if (n.review.kind) x[n.review.kind]++;
    x.accSum += n.review.acc;
    x.n++;
  }
  for (const k of ['white', 'black']) s[k].accuracy = s[k].n ? Math.round(s[k].accSum / s[k].n) : null;
  return s;
}
