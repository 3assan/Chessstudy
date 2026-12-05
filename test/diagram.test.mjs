import assert from 'node:assert';
import { decodeBoard, placementFromLabels, CLASSES } from '../src/diagram.js';
import { textWithDiagrams } from '../src/pagetext.js';
import { parseBook } from '../src/notation.js';
import * as T from '../src/tree.js';

// decodeBoard keeps one king a side and no pawns on the edge ranks
const P = (label, p = 0.9) => CLASSES.map((c) => (c === label ? p : (1 - p) / 12));
const probs = Array.from({ length: 64 }, () => P('empty'));
probs[4] = P('k', 0.6); probs[5] = P('k', 0.9); probs[60] = P('K'); probs[0] = P('p', 0.5);
const labels = decodeBoard(probs);
assert.equal(labels.filter((l) => l === 'k').length, 1);
assert.equal(labels[5], 'k');
assert.notEqual(labels[0], 'p');
assert.equal(placementFromLabels(labels).split('/')[7], '4K3');

// FEN from a diagram: castling guessed, illegal positions refused
assert.equal(T.fenFromPlacement('r3k2r/8/8/8/8/8/8/R3K2R', 'w', 12), 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 12');
assert.equal(T.fenFromPlacement('8/8/8/8/8/8/8/8', 'w', 1), null);

// marker goes before the first line under the diagram in the same column
const lines = [
  { text: '16.Rac1', x0: 300, x1: 380, y: 600 },
  { text: 'Left column text', x0: 30, x1: 250, y: 500 },
  { text: '16...Nf8', x0: 300, x1: 380, y: 300 },
];
const txt = textWithDiagrams(lines, [{ id: 0, x0: 300, x1: 450, y0: 320, y1: 580 }]);
assert.ok(txt.indexOf('⟦D0⟧') > txt.indexOf('Left column') && txt.indexOf('⟦D0⟧') < txt.indexOf('16...Nf8'));

// a line that starts from a diagram: side to move from the following move number
const d = { id: 0, placement: '5rk1/1b3Np1/p1n3p1/1p6/8/P7/BP3PPP/4R1K1' };
const r = parseBook([{ page: 14, text: 'Black cannot recapture.\n⟦D0⟧\n23...Kh7 24.Nd6 Rd8 25.Nxb7 Rd7 and White wins.' }], { lang: 'en', diagrams: [d] });
assert.equal(r.games.length, 1);
assert.ok(r.games[0].fromDiagram);
assert.equal(T.mainline(r.games[0].tree).slice(1).map((n) => n.san).join(' '), 'Kh7 Nd6 Rd8 Nxb7 Rd7');
console.log('diagram tests passed');
