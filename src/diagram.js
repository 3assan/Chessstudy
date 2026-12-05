// Chess diagrams in book pages: find the boards in a page image and cut them into 64 squares.
// Works on a grayscale raster (one byte per pixel), so the same code runs in the browser and in tests.

/** Grayscale Uint8Array from RGBA ImageData. */
export function toGray(rgba, w, h) {
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000;
  return g;
}

/**
 * Find square board frames: two long horizontal dark lines of equal extent, a board's width apart,
 * joined by dark vertical lines. Returns [{ x, y, size }] for the inside of each frame (the 8x8 area).
 */
export function findBoards(g, w, h, { minSize = 120, dark = 140 } = {}) {
  const isDark = (x, y) => g[y * w + x] < dark;
  // 1. horizontal segments
  const segs = [];
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x <= w; x++) {
      if (x < w && isDark(x, y)) run++;
      else {
        if (run >= minSize) segs.push({ y, x0: x - run, x1: x - 1 });
        run = 0;
      }
    }
  }
  // merge segments on neighbouring rows into lines (a frame is often 1-4 px thick)
  const lines = [];
  for (const s of segs) {
    const l = lines.find((L) => s.y - L.y1 <= 1 && Math.abs(L.x0 - s.x0) <= 3 && Math.abs(L.x1 - s.x1) <= 3);
    if (l) { l.y1 = s.y; l.x0 = Math.min(l.x0, s.x0); l.x1 = Math.max(l.x1, s.x1); } else lines.push({ y0: s.y, y1: s.y, x0: s.x0, x1: s.x1 });
  }
  // a scanned page can be slightly skewed, so a vertical side may wander by a pixel
  const colDark = (x, y0, y1) => { let n = 0; for (let y = y0; y <= y1; y++) if (isDark(x, y) || (x > 0 && isDark(x - 1, y)) || (x + 1 < w && isDark(x + 1, y))) n++; return n / (y1 - y0 + 1); };
  const boards = [];
  const used = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) continue;
    const top = lines[i];
    const width = top.x1 - top.x0 + 1;
    for (let j = i + 1; j < lines.length; j++) {
      const bot = lines[j];
      if (used.has(j)) continue;
      if (Math.abs(bot.x0 - top.x0) > 4 || Math.abs(bot.x1 - top.x1) > 4) continue;
      const height = bot.y1 - top.y0 + 1;
      if (height < width * 0.9 || height > width * 1.1) continue;
      // vertical sides must be dark too
      let left = -1, right = -1;
      const lx0 = Math.min(top.x0, bot.x0), rx1 = Math.max(top.x1, bot.x1);
      for (let x = lx0; x < lx0 + 7; x++) if (colDark(x, top.y1 + 1, bot.y0 - 1) > 0.85) left = x;
      for (let x = rx1; x > rx1 - 7; x--) if (colDark(x, top.y1 + 1, bot.y0 - 1) > 0.85) right = x;
      if (left < 0 || right < 0) continue;
      // the inside: just past the frame on every side
      const x0 = left + 1, x1 = right - 1, y0 = top.y1 + 1, y1 = bot.y0 - 1;
      const size = Math.round(((x1 - x0 + 1) + (y1 - y0 + 1)) / 2);
      if (size < minSize * 0.8) continue;
      boards.push({ x: x0, y: y0, size, frame: { x: top.x0, y: top.y0, w: width, h: height } });
      used.add(i); used.add(j);
      break;
    }
  }
  return boards;
}

/**
 * Cut a board into 64 square images of S x S pixels, values 0 (black) .. 1 (white),
 * row by row from the top-left square as printed.
 */
export function squareImages(g, w, h, board, S = 32) {
  const out = [];
  const step = board.size / 8;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const img = new Float32Array(S * S);
      const sx = board.x + c * step, sy = board.y + r * step;
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          // box-filter the source pixels that map to this output pixel
          const ax = sx + (x / S) * step, bx = sx + ((x + 1) / S) * step;
          const ay = sy + (y / S) * step, by = sy + ((y + 1) / S) * step;
          let sum = 0, n = 0;
          for (let yy = Math.floor(ay); yy < Math.max(Math.floor(ay) + 1, Math.ceil(by)); yy++) {
            for (let xx = Math.floor(ax); xx < Math.max(Math.floor(ax) + 1, Math.ceil(bx)); xx++) {
              if (xx >= 0 && yy >= 0 && xx < w && yy < h) { sum += g[yy * w + xx]; n++; }
            }
          }
          img[y * S + x] = n ? sum / n / 255 : 1;
        }
      }
      out.push(img);
    }
  }
  return out;
}

export const CLASSES = ['empty', 'P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k'];

/** FEN placement from 64 class labels (row 0 = top of the printed board). */
export function placementFromLabels(labels, flipped = false) {
  const rows = [];
  for (let r = 0; r < 8; r++) {
    let row = '';
    let empty = 0;
    for (let c = 0; c < 8; c++) {
      const i = flipped ? (7 - r) * 8 + (7 - c) : r * 8 + c;
      const l = labels[i];
      if (l === 'empty') empty++;
      else { if (empty) row += empty; empty = 0; row += l; }
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join('/');
}

/**
 * How much a found frame looks like a chessboard: printed boards shade alternate squares.
 * Returns the difference in ink between the two square colours (0..1); a plain box scores near 0.
 */
export function checkerScore(g, w, h, board) {
  const step = board.size / 8;
  const ink = [0, 0];
  const cnt = [0, 0];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      let sum = 0, n = 0;
      const x0 = Math.round(board.x + c * step + step * 0.1), y0 = Math.round(board.y + r * step + step * 0.1);
      const x1 = Math.round(board.x + (c + 1) * step - step * 0.1), y1 = Math.round(board.y + (r + 1) * step - step * 0.1);
      // only the corners of the square, which a piece rarely covers
      for (const [cx, cy] of [[x0, y0], [x1 - 3, y0], [x0, y1 - 3], [x1 - 3, y1 - 3]]) {
        for (let y = cy; y < cy + 3; y++) for (let x = cx; x < cx + 3; x++) { sum += g[y * w + x] < 140 ? 1 : 0; n++; }
      }
      ink[(r + c) % 2] += sum / n;
      cnt[(r + c) % 2]++;
    }
  }
  return Math.abs(ink[1] / cnt[1] - ink[0] / cnt[0]);
}

/**
 * Turn per-square class probabilities into a board that obeys the basic rules: exactly one king of
 * each colour (on its most likely square), no pawns on the first or last rank, at most 8 pawns a side.
 * probs: 64 arrays of CLASSES.length numbers, top-left square first. Returns 64 labels.
 */
export function decodeBoard(probs) {
  const idx = (l) => CLASSES.indexOf(l);
  const labels = probs.map((p) => CLASSES[p.indexOf(Math.max(...p))]);
  const best = (p, banned) => { let b = -1; for (let i = 0; i < p.length; i++) if (!banned.includes(CLASSES[i]) && (b < 0 || p[i] > p[b])) b = i; return CLASSES[b]; };
  for (const k of ['K', 'k']) {
    let at = 0;
    for (let i = 1; i < 64; i++) if (probs[i][idx(k)] > probs[at][idx(k)]) at = i;
    for (let i = 0; i < 64; i++) {
      if (i === at) labels[i] = k;
      else if (labels[i] === k) labels[i] = best(probs[i], ['K', 'k']);
    }
  }
  for (let i = 0; i < 64; i++) if ((i < 8 || i >= 56) && /^[Pp]$/.test(labels[i])) labels[i] = best(probs[i], ['P', 'p', 'K', 'k']);
  for (const p of ['P', 'p']) {
    const at = labels.map((l, i) => [l, i]).filter(([l]) => l === p).sort((a, b) => probs[b[1]][idx(p)] - probs[a[1]][idx(p)]);
    for (const [, i] of at.slice(8)) labels[i] = best(probs[i], ['P', 'p', 'K', 'k']);
  }
  return labels;
}
