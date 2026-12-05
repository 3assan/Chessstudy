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

export const KINDS = {
  blunder: { nag: 4, label: 'Blunder', min: 15 },
  mistake: { nag: 2, label: 'Mistake', min: 10 },
  inaccuracy: { nag: 6, label: 'Inaccuracy', min: 5 },
};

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
  return { kind, loss, acc, white, best: before.best || null };
}

export function summarize(nodes) {
  const side = () => ({ blunder: 0, mistake: 0, inaccuracy: 0, accSum: 0, n: 0 });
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
