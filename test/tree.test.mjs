import * as T from '../src/tree.js';
import { SAMPLE_PGN } from '../src/sample.js';
import assert from 'node:assert';
const [t] = T.parseGames(SAMPLE_PGN);
assert.equal(T.mainline(t).length, 34);
const pgn = T.toPgn(t);
const [t2] = T.parseGames(pgn);
assert.equal(T.toPgn(t2), pgn, 'PGN round-trip');
let n = t.root;
for (const u of ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'e1g1']) { n = T.playUci(t, n, u); assert(n, u); }
assert.equal(n.san, 'O-O'); assert.equal(n.uci, 'e1g1');
const r = T.newTree('8/P7/8/8/8/8/8/k6K w - - 0 1');
const p = T.playUci(r, r.root, 'a7a8n'); assert.equal(p.san, 'a8=N'); assert.equal(p.uci, 'a7a8n');
assert.deepEqual(T.uciLineToSan(t.root.fen, ['e2e4', 'e7e5', 'g1f3']).map((x) => x.san), ['e4', 'e5', 'Nf3']);
assert.equal(T.playUci(t, t.root, 'e2e5'), null);
// evals: written once, never as #undefined; broken old tags are cleaned up
{
  const [g] = T.parseGames('1. e3 { [%eval #undefined,15] [%eval #undefined,15] } c5 { good [%eval #undefined,19] } *');
  const m = T.mainline(g);
  assert.equal(m[1].comment || '', ''); assert.equal(m[2].comment, 'good');
  m[1].eval = { cp: 25, mate: undefined, depth: 15 }; m[2].eval = { cp: undefined, mate: 3, depth: 19 };
  const out = T.toPgn(g, { evals: true });
  assert(!/undefined/.test(out), out);
  const [g2] = T.parseGames(out); const m2 = T.mainline(g2);
  assert.equal(m2[1].eval.cp, 25); assert.equal(m2[2].eval.mate, 3);
  assert.equal(T.toPgn(g2, { evals: true }), out, 'evals not duplicated');
}
console.log(pgn); console.log('all tree tests passed');
