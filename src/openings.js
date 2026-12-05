// Opening book: positions from the Lichess chess-openings list (CC0, github.com/lichess-org/chess-openings).
// tools/make_openings.mjs turns it into public/openings.json: a hash of each position (pieces, side to move,
// castling) mapped to the opening name it belongs to.
export function posKey(fen) {
  const f = fen.split(' ');
  const s = `${f[0]} ${f[1]} ${f[2]}`;
  let h = 0x811c9dc5; // FNV-1a, 32 bits
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
let book = null;
export async function loadBook() {
  if (!book) book = fetch('openings.json').then((r) => r.json()).catch(() => null);
  return book;
}
/** Opening name for a position, '' for a book position with no name of its own, undefined if not in the book. */
export function lookup(b, fen) {
  if (!b) return undefined;
  const i = b.pos[posKey(fen)];
  return i === undefined ? undefined : i < 0 ? '' : b.names[i];
}
