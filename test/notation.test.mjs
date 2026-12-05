import assert from 'node:assert';
import { parseBook } from '../src/notation.js';
import * as T from '../src/tree.js';

const en = `Chapter 3. Open lines

Game 7  Paul Morphy – Duke Karl, Paris 1858

1.e4 e5 2.♘f3 d6 Philidor's Defence. 3.d4 ♗g4?! Black pins the knight. (3...exd4 4.♘xd4 ♘f6 is more solid.)
4.dxe5 ♗xf3 5.♕xf3 dxe5 6.♗c4 ♘f6 7.♕b3 ♕e7 8.♘c3 c6 9.♗g5 b5? 10.♘xb5! cxb5
11.♗xb5+ ♘bd7 12.0–0–0 ♖d8 13.♖xd7! ♖xd7 14.♖d1 ♕e6 15.♗xd7+ ♘xd7 16.♕b8+!! ♘xb8 17.♖d8# 1–0

Game 8  Anderssen – Kieseritzky, London 1851

1.e4 e5 2.f4 exf4 3.Bc4 Qh4+ 4.Kf1 b5 5.Bxb5 Nf6 6.Nf3 Qh6 7.d3 Nh5 8.Nh4 Qg5 9.Nf5 c6 10.g4 Nf6
11.Rg1! cxb5 12.h4 Qg6 13.h5 Qg5 14.Qf3 Ng8 15.Bxf4 Qf6 16.Nc3 Bc5 17.Nd5 Qxb2 18.Bd6 Bxg1
(18...Qxa1+ 19.Ke2 Qb2 also loses.) 19.e5 Qxa1+ 20.Ke2 Na6 21.Nxg7+ Kd8 22.Qf6+ Nxf6 23.Be7# 1-0

In this position from a diagram 24...Rd8 25.Qb3 cannot be placed.`;
let r = parseBook([{ page: 12, text: en }], { lang: 'auto' });
console.log('lang', r.lang, 'games', r.games.length, 'moves', r.moves, 'frags', r.fragments);
assert.equal(r.games.length, 2);
const g1 = r.games[0].tree;
assert.equal(T.mainline(g1).length, 34);
assert.equal(g1.headers.White, 'Paul Morphy'); assert.equal(g1.headers.Result, '1-0');
console.log(T.toPgn(g1));
const g2 = r.games[1].tree;
assert.equal(T.mainline(g2).length, 46);
console.log(T.toPgn(g2).split('\n\n')[1].slice(0, 500));

const de = `1.e4 e5 2.Sf3 Sc6 3.Lb5 a6 4.La4 Sf6 5.0-0 Le7 6.Te1 b5 7.Lb3 d6 8.c3 0-0 9.h3 Sb8 10.d4 Sbd7 11.Sbd2 Lb7 12.Lc2 Te8 =`;
r = parseBook([{ page: 1, text: de }], { lang: 'auto' });
console.log('german ->', r.lang, r.moves); assert.equal(r.lang, 'de'); assert.equal(r.moves, 24);

const merge = `1.e4 e5 2.Nf3 Nc6 3.Bb5 is the Ruy Lopez. 1.e4 e5 2.Nf3 Nc6 3.Bc4 is the Italian Game. 1.e4 c5 is the Sicilian.`;
r = parseBook([{ page: 1, text: merge }], { lang: 'en', split: false });
console.log('merged games', r.games.length); assert.match(T.toPgn(r.games[0].tree), /3\. Bb5 \{ is the Ruy Lopez\. \}/); console.log(T.toPgn(r.games[0].tree).split('\n\n')[1]);
const sym = '1.e4 e5 2.\uE001f3 \uE002c6 3.\uE003c4 \uE001f6 4.d3 \uE003c5 5.O-O';
r = parseBook([{ page: 1, text: sym }], { lang: 'en' });
console.log('unknown', r.unknown.map(([c, n]) => c.codePointAt(0).toString(16) + ':' + n), 'moves', r.moves);
r = parseBook([{ page: 1, text: sym }], { lang: 'en', symbols: { '\uE001': 'N', '\uE002': 'N', '\uE003': 'B' } });
assert.equal(r.moves, 9);
// a figurine font with no text mapping: every piece comes out as the same character
const blank = en.split('\n\n').slice(0, 3).join('\n\n').replace(/[♔♕♖♗♘]/g, '\u0000');
r = parseBook([{ page: 1, text: blank }], { lang: 'en' });
assert.equal(r.games.length, 1);
assert.equal(T.mainline(r.games[0].tree).length, 34, 'all 33 moves of the Opera Game recovered');
assert.match(T.toPgn(r.games[0].tree), /13\. Rxd7 \$1 Rxd7 14\. Rd1/);
console.log('notation tests passed');
{
  const prose = `Game 1 Paul Morphy – Duke Karl, Paris 1858
1.e4 e5 2.\0f3 d6 3.d4 \0g4?! 4.dxe5 \0xf3 5.\0xf3 dxe5 6.\0c4 \0f6 7.\0b3 \0e7
White threatens both f7 and b7. 8.\0c3 c6 9.\0g5 b5? 10.\0xb5! cxb5 11.\0xb5+ \0bd7 12.0–0–0 \0d8
Now every white piece takes part. 12...\0b4 was no better: 13.\0xf6 gxf6 14.\0xb4 and White wins.
13.\0xd7! \0xd7 14.\0d1 \0e6 15.\0xd7+ \0xd7 16.\0b8+!! \0xb8 17.\0d8# 1–0`;
  const r2 = parseBook([{ page: 2, text: prose }], { lang: 'en' });
  const pgn = T.toPgn(r2.games[0].tree).replace(/\s+/g, ' ');
  assert.match(pgn, /10\. Nxb5 \$1 cxb5 11\. Bxb5\+ Nbd7 12\. O-O-O Rd8/);
  assert.match(pgn, /\(12\.\.\. Qb4 \{ was no better: \} 13\. Bxf6 gxf6 14\. Qxb4/);
  assert.match(pgn, /17\. Rd8# 1-0/);
  console.log('unbracketed side line test passed');
}
