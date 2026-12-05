// node tools/make_openings.mjs  →  public/openings.json   (source: data/openings/*.tsv, CC0)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { parseFen, makeFen, INITIAL_FEN } from 'chessops/fen';
import { Chess } from 'chessops/chess';
import { parseSan } from 'chessops/san';
import { posKey } from '../src/openings.js';
const names = [], pos = {};
for (const f of readdirSync('data/openings').filter((x) => x.endsWith('.tsv')).sort()) {
  for (const line of readFileSync('data/openings/' + f, 'utf8').split('\n').slice(1)) {
    const [eco, name, pgn] = line.split('\t');
    if (!pgn) continue;
    const p = Chess.fromSetup(parseFen(INITIAL_FEN).unwrap()).unwrap();
    const sans = pgn.replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/);
    let ok = true;
    for (const san of sans) {
      const m = parseSan(p, san);
      if (!m) { ok = false; break; }
      p.play(m);
      const k = posKey(makeFen(p.toSetup()));
      if (!(k in pos)) pos[k] = -1;
    }
    if (!ok) { console.warn('skipped', name, pgn); continue; }
    names.push(`${eco} ${name}`);
    pos[posKey(makeFen(p.toSetup()))] = names.length - 1; // the line's last position carries its name
  }
}
writeFileSync('public/openings.json', JSON.stringify({ source: 'lichess-org/chess-openings (CC0)', names, pos }));
console.log(names.length, 'openings,', Object.keys(pos).length, 'positions');
