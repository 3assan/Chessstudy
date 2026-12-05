// Themes: light/dark, the app's colour, board colours and piece set. Kept on this device.
const KEY = 'fianchetto.theme';
export const APPEARANCE = [['system', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']];
export const APP_COLOURS = {
  green: { name: 'Green', felt: '#1d4630' }, blue: { name: 'Blue', felt: '#1f3d63' }, purple: { name: 'Purple', felt: '#3d2c5e' },
  brown: { name: 'Brown', felt: '#4b3424' }, red: { name: 'Red', felt: '#5c2329' }, slate: { name: 'Slate', felt: '#2c3540' },
  black: { name: 'Black', felt: '#171a18' },
};
export const BOARDS = {
  green: { name: 'Green', light: '#ecebd2', dark: '#7c995d' }, brown: { name: 'Brown', light: '#f0d9b5', dark: '#b58863' },
  blue: { name: 'Blue', light: '#dee3e6', dark: '#8ca2ad' }, ice: { name: 'Ice', light: '#e6f0f5', dark: '#7fa6c2' },
  purple: { name: 'Purple', light: '#ebe4f2', dark: '#9479b4' }, coral: { name: 'Coral', light: '#f3e6dc', dark: '#d1876b' },
  grey: { name: 'Grey', light: '#e8e8e8', dark: '#a3a3a3' }, book: { name: 'Book (print)', light: '#ffffff', dark: '#c4c4c4' },
  night: { name: 'Night', light: '#9aa7b3', dark: '#56677a' },
};
export const PIECES = { cburnett: 'Classic', merida: 'Merida', chessnut: 'Chessnut', spatial: 'Spatial', celtic: 'Celtic', mpchess: 'Book (mpchess)', shapes: 'Shapes', rhosgfx: 'Pixel' };
const ROLES = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };

export function load() {
  let t = {};
  try { t = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { /* defaults */ }
  return { appearance: 'system', app: 'green', board: 'green', pieces: 'cburnett', ...t };
}
export function save(t) { try { localStorage.setItem(KEY, JSON.stringify(t)); } catch (e) { /* private mode */ } }
export const pieceUrl = (set, code) => `pieces/${set}/${code}.svg`;

export function apply(t) {
  const root = document.documentElement;
  if (t.appearance === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t.appearance);
  const app = APP_COLOURS[t.app] || APP_COLOURS.green, b = BOARDS[t.board] || BOARDS.green;
  root.style.setProperty('--felt', app.felt);
  root.style.setProperty('--sq-light', b.light);
  root.style.setProperty('--sq-dark', b.dark);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = app.felt;
  let css = '';
  if (PIECES[t.pieces] && t.pieces !== 'cburnett') {
    for (const c of ['w', 'b']) for (const [k, role] of Object.entries(ROLES)) {
      css += `.cg-wrap piece.${role}.${c === 'w' ? 'white' : 'black'}{background-image:url(${pieceUrl(t.pieces, c + k)})}`;
    }
  }
  let el = document.getElementById('pieceTheme');
  if (!el) { el = document.createElement('style'); el.id = 'pieceTheme'; document.head.appendChild(el); }
  el.textContent = css;
  if (css) { // a copy of the app without the piece files: fall back to the built-in set
    const img = new Image();
    img.onerror = () => { if (el.textContent === css) el.textContent = ''; };
    img.src = pieceUrl(t.pieces, 'wN');
  }
}
