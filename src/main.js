import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';
import './style.css';
import { Chessground } from 'chessground';
import { chessgroundDests } from 'chessops/compat';
import * as T from './tree.js';
import { Engine } from './engine.js';
import * as S from './storage.js';
import { winPct, evalText, classify, summarize, KINDS, GOOD, BAD, MARKED, ORDER, badgeSvg, nagBadgeSvg } from './review.js';
import * as OB from './openings.js';
import * as TH from './themes.js';
import { SAMPLE_PGN } from './sample.js';
import { parseBook, LANGS } from './notation.js';
import * as IDB from './idb.js';
import * as AI from './ai.js';
import * as CL from './classroom.js';

const $ = (id) => document.getElementById(id);
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------------- state ----------------
const st = {
  db: S.load(),
  study: null,
  chIdx: 0,
  tree: null,
  cur: null,
  orientation: 'white',
  engineOn: false,
  lines: {},
  reviewing: false,
  pendingPromo: null,
};
const engine = new Engine('engine/stockfish.js');
window.fianchetto = st; window.fianchettoBook = () => bk; // handy for debugging in the console

// ---------------- board ----------------
const cg = Chessground($('board'), {
  coordinates: true,
  animation: { enabled: true, duration: 180 },
  movable: { free: false, color: 'white', showDests: true, events: { after: onBoardMove } },
  draggable: { showGhost: true },
  highlight: { lastMove: true, check: true },
  drawable: { enabled: true, onChange: (shapes) => { if (st.cur) { st.cur.shapes = shapes.map((s) => ({ orig: s.orig, dest: s.dest, brush: s.brush })); persist(); } } },
});
// chessground remembers where the board is on the page; when something above or beside it changes
// size (the homework bar, the side panel), the board moves without resizing, so tell it to look again
{
  let raf = 0;
  const relayout = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => cg.redrawAll()); };
  const ro = new ResizeObserver(relayout);
  ro.observe(document.querySelector('.board-wrap'));
  ro.observe(document.querySelector('.stage'));
  ro.observe(document.querySelector('.app'));
}

function onBoardMove(orig, dest) {
  if (ed.on) return;
  if (CL.solving()) { CL.onSolveMove(orig, dest); return; }
  const pos = T.posOf(st.cur);
  const piece = pos.board.get(squareIndex(orig));
  const lastRank = dest[1] === '8' || dest[1] === '1';
  if (piece && piece.role === 'pawn' && lastRank) { askPromotion(orig, dest, pos.turn); return; }
  playMove(orig + dest);
}
const squareIndex = (k) => (k.charCodeAt(0) - 97) + 8 * (+k[1] - 1);

function askPromotion(orig, dest, color) {
  const box = $('promo');
  box.innerHTML = ['queen', 'knight', 'rook', 'bishop'].map((r) => `<button type="button" data-r="${r[0] === 'k' ? 'n' : r[0]}" aria-label="Promote to ${r}"><piece class="${r} ${color}"></piece></button>`).join('');
  box.hidden = false;
  st.pendingPromo = { orig, dest };
}
$('promo').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  const p = st.pendingPromo;
  $('promo').hidden = true;
  st.pendingPromo = null;
  if (b && p) playMove(p.orig + p.dest + b.dataset.r); else syncBoard();
});

function playMove(uci) {
  const child = T.playUci(st.tree, st.cur, uci);
  if (!child) { syncBoard(); return; }
  setNode(child);
  persist();
}

function syncBoard() {
  const n = st.cur;
  const pos = T.posOf(n);
  const ended = pos.isEnd();
  cg.set({
    fen: n.fen,
    orientation: st.orientation,
    turnColor: pos.turn,
    check: pos.isCheck() ? pos.turn : false,
    lastMove: n.uci ? [n.uci.slice(0, 2), n.uci.slice(2, 4)] : undefined,
    movable: { color: ended ? undefined : pos.turn, dests: ended ? new Map() : chessgroundDests(pos) },
  });
  cg.setShapes(n.shapes.map((s) => ({ ...s })));
  drawAutoShapes();
  renderPlayers();
}

function drawAutoShapes() {
  const shapes = [];
  const n = st.cur;
  const r = n && n.review;
  const nag = n && n.nags.find((g) => T.MOVE_NAGS.includes(g));
  // on the square the move went to: your own annotation (!, ?, !!…) if you added one, else the review's mark
  const mark = nag ? nagBadgeSvg(nag) : r && r.kind ? badgeSvg(r.kind) : '';
  if (mark && n.uci) shapes.push({ orig: n.uci.slice(2, 4), customSvg: { html: `<g transform="translate(58,1) scale(.42)">${mark}</g>` } });
  if (st.engineOn) {
    const ks = Object.keys(st.lines).map(Number).sort((a, b) => a - b);
    ks.forEach((k, i) => {
      const u = st.lines[k].pv[0];
      if (u) shapes.push({ orig: u.slice(0, 2), dest: u.slice(2, 4), brush: i === 0 ? 'paleBlue' : 'paleGrey', modifiers: { lineWidth: i === 0 ? 12 : 7 } });
    });
  }
  cg.setAutoShapes(shapes);
}

// ---------------- navigation ----------------
// ---------- where you were: study, chapter, move, tab (so a reload comes back to it) ----------
const VIEW_KEY = 'fianchetto.view';
function saveView() {
  clearTimeout(saveView.t);
  saveView.t = setTimeout(() => {
    if (!st.study || !st.tree || !st.cur) return;
    const path = [];
    for (let n = st.cur; n.parent; n = n.parent) path.unshift(n.parent.children.indexOf(n));
    const tab = TABS.find((t) => !$('pane-' + t).hidden) || 'analysis';
    try { localStorage.setItem(VIEW_KEY, JSON.stringify({ studyId: st.study.id, chIdx: st.chIdx, path, tab, scroll: Math.round(window.scrollY) })); } catch (e) { /* private mode */ }
  }, 250);
}
function readView() { try { return JSON.parse(localStorage.getItem(VIEW_KEY) || 'null'); } catch (e) { return null; } }
function setNode(n) {
  if (CL.solving()) CL.exitSolve();
  if (ed.on) { ed.on = false; $('editor').hidden = true; cg.set({ movable: { free: false }, draggable: { deleteOnDropOff: false } }); }
  st.cur = n;
  st.lines = {};
  saveView();
  syncBoard();
  renderMoves();
  renderAnnot();
  renderEvalBar();
  drawGraph();
  renderAiFor(n);
  if (st.engineOn && !st.reviewing) analyse();
}
const go = {
  first: () => setNode(st.tree.root),
  prev: () => st.cur.parent && setNode(st.cur.parent),
  next: () => st.cur.children[0] && setNode(st.cur.children[0]),
  last: () => { let n = st.cur; while (n.children[0]) n = n.children[0]; setNode(n); },
};
$('navFirst').onclick = go.first;
$('navPrev').onclick = go.prev;
$('navNext').onclick = go.next;
$('navLast').onclick = go.last;
$('navFlip').onclick = flip;
function flip() {
  st.orientation = st.orientation === 'white' ? 'black' : 'white';
  const ch = chapter();
  if (ch) ch.orientation = st.orientation;
  S.save(st.db);
  syncBoard();
  renderEvalBar();
}
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (k === 'ArrowLeft') go.prev(); else if (k === 'ArrowRight') go.next();
  else if (k === 'ArrowUp' || k === 'Home') go.first(); else if (k === 'ArrowDown' || k === 'End') go.last();
  else if (k === 'f') flip(); else if (k === 'e') { $('engineToggle').click(); } else return;
  e.preventDefault();
});
// swipe on the move list area is noisy on phones; use the nav buttons and keys instead.

// ---------------- players ----------------
function renderPlayers() {
  const h = st.tree.headers;
  const p = (c) => {
    const name = (c === 'white' ? h.White : h.Black) || '?';
    const elo = c === 'white' ? h.WhiteElo : h.BlackElo;
    return `<span class="dot ${c[0]}"></span>${escHtml(name === '?' ? (c === 'white' ? 'White' : 'Black') : name)}${elo ? ` <span class="res">${escHtml(elo)}</span>` : ''}`;
  };
  const top = st.orientation === 'white' ? 'black' : 'white';
  $('pTop').innerHTML = p(top);
  $('pBottom').innerHTML = p(st.orientation);
}

// ---------------- move list ----------------
function nagHtml(n) {
  return n.nags.map((g) => T.NAG_SYMBOLS[g]).filter(Boolean).map((s) => `<span class="nag">${s}</span>`).join('');
}
function tok(n, force) {
  const cls = ['mv'];
  if (n === st.cur) cls.push('cur');
  if (n.review && MARKED.includes(n.review.kind)) cls.push(n.review.kind);
  const num = T.moveNumber(n, force);
  return `<span class="${cls.join(' ')}" data-id="${n.id}">${num ? `<span class="num">${num.trim()}</span>` : ''}<span class="san">${escHtml(n.san)}</span>${nagHtml(n)}</span> `;
}
const cmt = (n) => (n.comment ? `<span class="cmt">${escHtml(n.comment)}</span> ` : '');
function lineHtml(node, force) {
  let html = '';
  let n = node;
  let need = force;
  while (n.children.length) {
    const [main, ...vars] = n.children;
    html += tok(main, need) + cmt(main);
    need = !!main.comment;
    if (vars.length) {
      html += '<div class="vars">' + vars.map((v) => `<span class="var">${tok(v, true)}${cmt(v)}${lineHtml(v, !!v.comment)}</span>`).join('') + '</div>';
      need = true;
    }
    n = main;
  }
  return html;
}
function renderMoves() {
  const el = $('moves');
  el.innerHTML = (st.tree.root.comment ? cmt(st.tree.root) : '') + lineHtml(st.tree.root, true);
  const c = el.querySelector('.mv.cur');
  if (c) {
    const top = c.offsetTop - el.offsetTop;
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - el.clientHeight / 2;
  } else if (st.cur === st.tree.root) el.scrollTop = 0;
}
$('moves').addEventListener('click', (e) => {
  const m = e.target.closest('.mv');
  if (m) { const n = st.tree.index.get(m.dataset.id); if (n) setNode(n); }
});

// ---------------- annotations ----------------
const NAG_BUTTONS = [...T.MOVE_NAGS, ...T.POS_NAGS];
const NAG_TITLES = { 1: 'Good move', 2: 'Mistake', 3: 'Brilliant move', 4: 'Blunder', 5: 'Interesting move', 6: 'Dubious move', 10: 'Equal position', 13: 'Unclear position', 14: 'White is slightly better', 15: 'Black is slightly better', 16: 'White is better', 17: 'Black is better', 18: 'White is winning', 19: 'Black is winning' };
$('nags').innerHTML = NAG_BUTTONS.map((g) => `<button type="button" class="nagb" data-nag="${g}" aria-pressed="false" title="${NAG_TITLES[g] || ''}">${T.NAG_SYMBOLS[g]}</button>`).join('');
$('nags').addEventListener('click', (e) => {
  const b = e.target.closest('.nagb');
  const n = st.cur;
  if (!b || !n.parent) return;
  const g = +b.dataset.nag;
  const group = T.MOVE_NAGS.includes(g) ? T.MOVE_NAGS : T.POS_NAGS;
  const had = n.nags.includes(g);
  n.nags = n.nags.filter((x) => !group.includes(x));
  if (!had) n.nags.push(g);
  n.nags.sort((a, b2) => a - b2);
  renderAnnot();
  renderMoves();
  drawAutoShapes();
  persist();
});
$('comment').addEventListener('input', (e) => {
  st.cur.comment = e.target.value;
  persist();
  clearTimeout(renderMoves.t);
  renderMoves.t = setTimeout(renderMoves, 300);
});
$('btnPromote').onclick = () => { T.promote(st.cur); renderMoves(); drawGraph(); persist(); };
let delArmed = false;
$('btnDelete').onclick = () => {
  const n = st.cur;
  if (!n.parent) return;
  if (!delArmed) { delArmed = true; $('btnDelete').textContent = 'Tap again to delete'; setTimeout(() => { delArmed = false; $('btnDelete').textContent = 'Delete from here'; }, 2500); return; }
  delArmed = false;
  $('btnDelete').textContent = 'Delete from here';
  const p = n.parent;
  T.removeNode(st.tree, n);
  setNode(p);
  persist();
};
function renderAnnot() {
  const n = st.cur;
  const isMove = !!n.parent;
  for (const b of $('nags').children) { b.setAttribute('aria-pressed', n.nags.includes(+b.dataset.nag)); b.disabled = !isMove; }
  const ta = $('comment');
  if (document.activeElement !== ta) ta.value = n.comment || '';
  ta.placeholder = isMove ? `Comment on ${T.moveNumber(n, true).trim()} ${n.san}…` : 'Comment on the starting position…';
  $('btnPromote').disabled = T.isOnMainline(n);
  $('btnDelete').disabled = !isMove;
  const r = n.review;
  const best = $('best');
  const badge = (k) => `<svg class="rv-ic" viewBox="0 0 100 100" aria-hidden="true">${badgeSvg(k)}</svg>`;
  const WHY = {
    brilliant: 'A sacrifice that works: the best move, giving up material.',
    great: 'The only good move here: the others lose a lot.',
    book: r && r.opening ? escHtml(r.opening) : 'Known opening theory.',
    best: 'The engine’s choice.',
    excellent: 'Almost as good as the best move.',
    good: 'A sound move, but there was a better one.',
  };
  if (r && r.kind && !BAD.includes(r.kind)) {
    const san = r.best && r.kind === 'good' && n.parent ? T.sanOf(n.parent.fen, r.best) : '';
    best.innerHTML = `${badge(r.kind)}<b style="color:${KINDS[r.kind].color}">${KINDS[r.kind].label}.</b> ${WHY[r.kind]}${san ? ` Best was <button type="button" id="playBest">${escHtml(san)}</button>.` : ''}`;
    if (san) $('playBest').onclick = () => { const c = T.playUci(st.tree, n.parent, r.best); if (c) { setNode(c); persist(); } };
  } else if (r && r.kind && r.best && n.parent) {
    const san = T.sanOf(n.parent.fen, r.best);
    best.innerHTML = `${badge(r.kind)}<b style="color:${KINDS[r.kind].color}">${KINDS[r.kind].label}.</b> ${r.kind === 'miss' ? 'You had a chance here. ' : ''}Best was <button type="button" id="playBest">${escHtml(san)}</button> (win chance −${Math.round(r.loss)}%)`;
    $('playBest').onclick = () => { const c = T.playUci(st.tree, n.parent, r.best); if (c) { setNode(c); persist(); } };
  } else best.textContent = '';
}

// ---------------- position editor ----------------
const ed = { on: false, piece: null };
const PAL = [['white', 'king'], ['white', 'queen'], ['white', 'rook'], ['white', 'bishop'], ['white', 'knight'], ['white', 'pawn'], null, ['black', 'king'], ['black', 'queen'], ['black', 'rook'], ['black', 'bishop'], ['black', 'knight'], ['black', 'pawn']];
$('palette').innerHTML = PAL.map((p, i) => (p ? `<button type="button" data-p="${i}" aria-pressed="false" aria-label="${p[0]} ${p[1]}"><piece class="${p[1]} ${p[0]}"></piece></button>` : `<button type="button" data-p="erase" class="erase" aria-pressed="false" aria-label="Remove pieces">×</button>`)).join('');
$('palette').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const same = ed.piece === b.dataset.p;
  ed.piece = same ? null : b.dataset.p;
  for (const x of $('palette').children) x.setAttribute('aria-pressed', x === b && !same);
});
function startEdit() {
  engine.stop();
  ed.on = true;
  $('editor').hidden = false;
  $('edMsg').textContent = '';
  $('edSide').value = T.posOf(st.cur).turn === 'white' ? 'w' : 'b';
  $('edHint').textContent = st.cur.parent ? 'This position will become a new chapter. Choose a piece, then tap squares to place it; drag pieces off the board to remove them.' : 'Choose a piece, then tap squares to place it. Drag pieces to move them, or off the board to remove them. Moves already in this chapter are kept where they are still legal.';
  cg.set({ movable: { free: true, color: 'both', dests: new Map() }, draggable: { deleteOnDropOff: true }, lastMove: undefined, check: false });
  cg.setAutoShapes([]);
  document.querySelector('.stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function endEdit() {
  ed.on = false;
  $('editor').hidden = true;
  cg.set({ movable: { free: false }, draggable: { deleteOnDropOff: false } });
  syncBoard();
}
cg.set({ events: { select: (key) => {
  if (!ed.on || !ed.piece) return;
  if (ed.piece === 'erase') cg.setPieces(new Map([[key, undefined]]));
  else { const [color, role] = PAL[+ed.piece]; cg.setPieces(new Map([[key, { color, role }]])); }
} } });
$('btnEdit').onclick = startEdit;
$('edCancel').onclick = endEdit;
$('edClear').onclick = () => cg.set({ fen: '8/8/8/8/8/8/8/8' });
$('edStart').onclick = () => cg.set({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR' });
$('edDone').onclick = () => {
  const side = $('edSide').value;
  const moveNo = +st.cur.fen.split(' ')[5] || 1;
  const fen = T.fenFromPlacement(cg.getFen(), side, moveNo);
  if (!fen) { $('edMsg').className = 'msg err'; $('edMsg').textContent = 'That is not a legal position: check there is one king of each colour, no pawns on the first or last rank, and the side not to move is not in check.'; return; }
  ed.on = false;
  $('editor').hidden = true;
  cg.set({ movable: { free: false }, draggable: { deleteOnDropOff: false } });
  if (st.cur.parent) { addChapter(T.newTree(fen, { ...st.tree.headers, FEN: undefined, SetUp: undefined })); return; }
  // replay the chapter's moves on the corrected start position, keeping what is still legal
  const old = st.tree;
  const nt = T.newTree(fen, { ...old.headers });
  const copy = (from, to) => {
    for (const c of from.children) {
      const n = T.playSan(nt, to, c.san);
      if (!n) continue;
      n.comment = c.comment; n.nags = [...c.nags]; n.shapes = c.shapes.map((x) => ({ ...x }));
      copy(c, n);
    }
  };
  nt.root.comment = old.root.comment;
  copy(old.root, nt.root);
  st.tree = nt;
  for (const n of nt.index.values()) n.review = null;
  renderReview();
  setNode(nt.root);
  persist();
};

// ---------------- engine ----------------
let renderPvTimer = null;
$('engineToggle').addEventListener('change', async (e) => {
  st.engineOn = e.target.checked;
  if (st.engineOn) {
    $('estat').textContent = 'Loading engine…';
    try { await engine.init(); $('engName').textContent = engine.name + ' (WebAssembly)'; } catch (err) {
      st.engineOn = false; e.target.checked = false;
      $('estat').textContent = 'Engine could not start in this browser';
      return;
    }
    analyse();
  } else {
    engine.stop();
    st.lines = {};
    $('estat').textContent = 'Off';
    $('pvs').innerHTML = '';
    drawAutoShapes();
  }
  renderEvalBar();
});
$('mpv').onchange = () => st.engineOn && analyse();
$('maxDepth').onchange = () => st.engineOn && analyse();

function analyse() {
  const node = st.cur;
  const pos = T.posOf(node);
  st.lines = {};
  if (pos.isEnd()) {
    engine.stop();
    $('estat').textContent = pos.isCheckmate() ? 'Checkmate' : pos.isStalemate() ? 'Stalemate' : 'Game over';
    $('pvs').innerHTML = '';
    drawAutoShapes();
    renderEvalBar();
    return;
  }
  $('estat').textContent = 'Thinking…';
  const depth = +$('maxDepth').value;
  engine.search(node.fen, { multipv: +$('mpv').value, depth: depth || undefined, infinite: !depth }, (info) => {
    if (st.cur !== node) return;
    st.lines[info.multipv] = info;
    if (info.multipv === 1 && (!node.eval || info.depth >= node.eval.depth) && !node.eval?.locked) node.eval = { cp: info.cp, mate: info.mate, depth: info.depth, best: info.pv[0] };
    if (info.multipv === 1) {
      const kn = info.nps ? ` · ${Math.round(info.nps / 1000)} kN/s` : '';
      $('estat').textContent = `Depth ${info.depth}${kn}`;
    }
    if (!renderPvTimer) renderPvTimer = setTimeout(() => { renderPvTimer = null; if (st.cur === node) { renderPvs(); drawAutoShapes(); renderEvalBar(); } }, 120);
  }).then((res) => {
    if (res && !res.cancelled && st.cur === node) { $('estat').textContent = $('estat').textContent.replace('Thinking…', '') + ' · done'; }
  });
}
function renderPvs() {
  const node = st.cur;
  const ks = Object.keys(st.lines).map(Number).sort((a, b) => a - b);
  $('pvs').innerHTML = ks.map((k) => {
    const L = st.lines[k];
    const ev = { cp: L.cp, mate: L.mate };
    const sans = T.uciLineToSan(node.fen, L.pv, 12);
    const moves = sans.map((m, i) => {
      const moverPly = m.ply - 1;
      const num = moverPly % 2 === 0 ? `<span class="n">${moverPly / 2 + 1}.</span>` : i === 0 ? `<span class="n">${Math.floor(moverPly / 2) + 1}…</span>` : '';
      return `${num}<span class="m" data-k="${k}" data-i="${i}">${escHtml(m.san)}</span>`;
    }).join(' ');
    return `<div class="pv"><span class="ev ${winPct(ev) >= 50 ? 'pos' : 'neg'}">${evalText(ev)}</span><span class="line">${moves}</span></div>`;
  }).join('');
}
$('pvs').addEventListener('click', (e) => {
  const m = e.target.closest('.m');
  if (!m) return;
  const L = st.lines[m.dataset.k];
  if (!L) return;
  let n = st.cur;
  for (const u of L.pv.slice(0, +m.dataset.i + 1)) { const c = T.playUci(st.tree, n, u); if (!c) break; n = c; }
  setNode(n);
  persist();
});

function currentEval() {
  if (st.engineOn && st.lines[1]) return { cp: st.lines[1].cp, mate: st.lines[1].mate };
  const n = st.cur;
  if (n.eval) return n.eval;
  return null;
}
function renderEvalBar() {
  const bar = $('evalbar');
  const ev = currentEval();
  bar.classList.toggle('off', !ev);
  bar.classList.toggle('flip', st.orientation === 'black');
  bar.firstElementChild.style.height = (ev ? winPct(ev) : 50) + '%';
  bar.title = ev ? 'Evaluation ' + evalText(ev) : 'Evaluation';
}

// ---------------- explanations ----------------
const evText = (L) => evalText({ cp: L.cp, mate: L.mate });
async function engineLines(fen, multipv = 3, depth = 16) {
  await engine.init();
  const res = await engine.search(fen, { multipv, depth });
  return Object.keys(res.lines || {}).map(Number).sort((a, b) => a - b).map((k) => res.lines[k]).filter(Boolean);
}
function lineSan(fen, L, max = 10) {
  return T.uciLineToSan(fen, L.pv, max).map((m, i) => {
    const mp = m.ply - 1;
    return (mp % 2 === 0 ? `${mp / 2 + 1}.` : i === 0 ? `${Math.floor(mp / 2) + 1}...` : '') + m.san;
  }).join(' ');
}
function materialText(fen) {
  const v = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  let w = 0, b = 0;
  for (const c of fen.split(' ')[0]) { const k = c.toLowerCase(); if (v[k]) { if (c === k) b += v[k]; else w += v[k]; } }
  return `material: White ${w}, Black ${b}`;
}
// Tools the model can call; they run on this device.
const aiTools = [
  {
    name: 'check_line',
    description: 'Check that a sequence of moves in SAN is legal from a position (FEN). Returns how many are legal, the moves as played, and the final FEN. Use it before writing any variation.',
    inputSchema: { type: 'object', properties: { fen: { type: 'string' }, moves: { type: 'array', items: { type: 'string' } } }, required: ['fen', 'moves'] },
    execute: ({ fen, moves }) => {
      let f = fen;
      const played = [];
      for (const m of moves || []) {
        const r = T.sanPlayFen(f, String(m));
        if (!r) return { legal: played.length, played, stoppedAt: m, error: `${m} is not legal here`, fen: f };
        played.push(r.san); f = r.fen;
      }
      return { legal: played.length, played, fen: f };
    },
  },
  {
    name: 'evaluate',
    description: 'Stockfish evaluation of a position (FEN): score from White\'s point of view in pawns or mate, and the best line in SAN.',
    inputSchema: { type: 'object', properties: { fen: { type: 'string' } }, required: ['fen'] },
    execute: async ({ fen }) => {
      try { T.posFromFen(fen); } catch (e) { return { error: 'not a legal FEN' }; }
      const ls = await engineLines(fen, 1, 14);
      return ls[0] ? { score: evText(ls[0]), bestLine: lineSan(fen, ls[0], 8) } : { error: 'no result (game over?)' };
    },
  },
];
async function positionBrief(node) {
  const pos = T.posOf(node);
  const h = st.tree.headers;
  const path = T.pathTo(node).slice(1);
  const hist = path.slice(-24).map((n, i) => (T.moveNumber(n, i === 0) + n.san).trim()).join(' ');
  const out = [];
  const who = h.White && h.White !== '?' ? `${h.White} vs ${h.Black || '?'}${h.Event && h.Event !== '?' ? ', ' + h.Event : ''}` : '';
  if (who) out.push(`Game: ${who}`);
  out.push(`Position (FEN): ${node.fen}`);
  out.push(`Side to move: ${pos.turn === 'white' ? 'White' : 'Black'}; ${materialText(node.fen)}${pos.isCheck() ? '; in check' : ''}`);
  if (hist) out.push(`Moves leading here${path.length > 24 ? ' (last 24)' : ''}: ${hist}`);
  else if (st.tree.root.fen !== T.INITIAL_FEN) out.push('This is the starting position of the chapter (from a diagram or a set-up position).');
  if (pos.isEnd()) out.push(pos.isCheckmate() ? 'The side to move is checkmated.' : 'The game is over (stalemate or draw by material).');
  else {
    $('aiNote').textContent = 'Asking Stockfish…';
    const ls = await engineLines(node.fen, 3, 16);
    if (ls.length) out.push('Stockfish (depth 16), best lines for the side to move:\n' + ls.map((L, i) => `  ${i + 1}. [${evText(L)}] ${lineSan(node.fen, L)}`).join('\n'));
  }
  const notes = [st.tree.root.comment && node !== st.tree.root ? `Chapter introduction: ${st.tree.root.comment}` : '', node.parent && node.parent.comment ? `Note before the last move: ${node.parent.comment}` : '', node.comment ? `Note on this position: ${node.comment}` : ''].filter(Boolean);
  if (notes.length) out.push('Notes from the book (they may contain scanning errors):\n' + notes.map((x) => '  ' + x.slice(0, 900)).join('\n'));
  return out.join('\n');
}
const AI_RULES = (lang) => `You are a strong chess coach explaining a position to a club player.
Rules:
- Use only the facts given here and what the tools return. Every concrete variation you write must first be checked with check_line from the right FEN; never write a move sequence you have not checked. Use evaluate if you need the engine's view of another position.
- Use standard algebraic notation (Nf3, exd5, O-O) and move numbers.
- Explain plans, ideas, pawn structure, piece activity and threats in plain words; say what the engine's evaluation means in practice.
- If a book note looks garbled by scanning, ignore it rather than guess.
- Be concise: about 120-220 words, short paragraphs, no headings, no tables.
- Write the answer in ${lang}${lang === 'Arabic' ? ', keeping chess moves in standard algebraic notation' : ''}.`;

let aiCtrl = null;
async function runExplain(kind, question = '') {
  const node = st.cur;
  const out = $('aiOut');
  const lang = $('aiLang').value;
  out.hidden = false;
  out.classList.toggle('rtl', lang === 'Arabic');
  out.textContent = 'Thinking…';
  $('aiActions').hidden = false;
  $('aiSave').hidden = true;
  $('aiStop').hidden = false;
  if (aiCtrl) aiCtrl.abort();
  aiCtrl = new AbortController();
  const ctrl = aiCtrl;
  const wasOn = st.engineOn;
  if (wasOn) engine.stop();
  try {
    const mode = await AI.available();
    if (!mode) { showAiSetup(); out.innerHTML = '<p class="err">To get explanations here, add your Anthropic API key in AI settings below.</p>'; $('aiStop').hidden = true; return; }
    const brief = await positionBrief(node);
    if (ctrl.signal.aborted || st.cur !== node) return;
    $('aiNote').textContent = 'Writing the explanation…';
    let task;
    if (kind === 'move' && node.parent) {
      const prevLines = await engineLines(node.parent.fen, 3, 16);
      const r = node.review;
      task = `Explain the move just played, ${T.moveNumber(node, true).trim()} ${node.san}: what it does, its idea, and how it compares with the alternatives.
Position before the move (FEN): ${node.parent.fen}
Stockfish before the move:\n${prevLines.map((L, i) => `  ${i + 1}. [${evText(L)}] ${lineSan(node.parent.fen, L)}`).join('\n')}
${r && r.kind ? `Game review marked this move as a ${r.kind} (win chance lost: ${Math.round(r.loss)}%).` : ''}`;
    } else if (kind === 'ask') {
      task = `Answer this question about the position: ${question}`;
    } else {
      task = 'Explain this position: who stands better and why, the key features (structure, weaknesses, piece activity, king safety), and the main plans for both sides. Mention the best move and its idea.';
    }
    const prompt = `${AI_RULES(lang)}\n\n${brief}\n\nTask: ${task}`;
    const text = await AI.ask(prompt, { tools: aiTools, signal: ctrl.signal, onText: (t) => { if (aiCtrl === ctrl) renderAi(t); } });
    if (aiCtrl !== ctrl) return;
    renderAi(text);
    node.ai = text;
    $('aiSave').hidden = false;
    $('aiNote').textContent = mode === 'claude' ? 'Answer by Claude, checked against Stockfish and the rules on this device.' : 'Answer from your API key, checked against Stockfish and the rules on this device.';
  } catch (e) {
    if (ctrl.signal.aborted) return;
    const msg = e && e.code === 'not_granted' ? 'Claude was not allowed to answer from this page.' : e && e.code === 'rate_limited' ? 'Too many questions just now: wait a minute and try again.' : (e && e.message) || 'Something went wrong.';
    out.innerHTML = `<p class="err">${escHtml(msg)}</p>`;
    if (e && e.code === 'no_key') showAiSetup();
  } finally {
    if (aiCtrl === ctrl) { $('aiStop').hidden = true; aiCtrl = null; }
    if (wasOn && st.engineOn && st.cur === node) analyse();
  }
}
function renderAi(t) {
  const html = escHtml(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  $('aiOut').innerHTML = html || '<p>…</p>';
}
function showAiSetup() {
  const d = $('aiSettings');
  d.hidden = false; d.open = true;
  const s = AI.settings();
  $('aiKey').value = s.apiKey || '';
  $('aiModel').value = s.model || '';
}
$('btnExplainPos').onclick = () => runExplain('position');
$('btnExplainMove').onclick = () => runExplain('move');
$('aiForm').addEventListener('submit', (e) => { e.preventDefault(); const q = $('aiQ').value.trim(); if (q) runExplain('ask', q); });
$('aiStop').onclick = () => { if (aiCtrl) aiCtrl.abort(); aiCtrl = null; $('aiStop').hidden = true; $('aiOut').innerHTML += '<p class="err">Stopped.</p>'; };
$('aiSave').onclick = () => { const n = st.cur; if (!n.ai) return; n.comment = (n.comment ? n.comment + ' ' : '') + n.ai.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim(); renderAnnot(); renderMoves(); persist(); $('aiSave').hidden = true; };
$('aiSaveKey').onclick = () => { AI.saveSettings({ apiKey: $('aiKey').value.trim(), model: $('aiModel').value.trim() }); $('aiNote').textContent = 'Saved on this device.'; };
AI.available().then((m) => { if (m !== 'claude') $('aiSettings').hidden = false; });
function renderAiFor(node) {
  $('btnExplainMove').disabled = !node.parent;
  if (aiCtrl) return;
  if (node.ai) { $('aiOut').hidden = false; renderAi(node.ai); $('aiActions').hidden = false; $('aiSave').hidden = false; }
  else { $('aiOut').hidden = true; $('aiActions').hidden = true; }
}

// ---------------- game review ----------------
function terminalEval(node) {
  const pos = T.posOf(node);
  if (pos.isCheckmate()) return { mate: 0, w: pos.turn === 'white' ? 'black' : 'white', depth: 99, locked: true };
  if (pos.isEnd()) return { cp: 0, depth: 99, locked: true };
  return null;
}
// the best line's evaluation, plus the second-best line's (to spot moves that were the only good one)
function evalOf(res) {
  const L = res.lines[1], L2 = res.lines[2];
  return { cp: L.cp, mate: L.mate, depth: L.depth, best: res.best, second: L2 ? { cp: L2.cp, mate: L2.mate } : null };
}
// the opening book loads in the background; reviews made before it arrives are redone when it does
let openingBook = null;
OB.loadBook().then((b) => { openingBook = b; if (b && st.tree && T.mainline(st.tree).some((n) => n.review)) { applyReview(false); renderReview(); renderMoves(); } });
function applyReview(addNags) {
  let inBook = !!openingBook && st.tree.root.fen === T.INITIAL_FEN;
  let opening = '';
  st.tree.opening = '';
  for (const n of T.mainline(st.tree).slice(1)) {
    const name = inBook ? OB.lookup(openingBook, n.fen) : undefined;
    if (name === undefined) inBook = false;
    else if (name) opening = name;
    n.review = classify(n, inBook);
    if (n.review && n.review.kind === 'book') { n.review.opening = opening; st.tree.opening = opening; }
    const k = n.review && KINDS[n.review.kind];
    if (addNags && k && k.nag && !n.nags.some((g) => T.MOVE_NAGS.includes(g))) n.nags.push(k.nag);
  }
}
$('btnReview').onclick = async () => {
  if (st.reviewing) return;
  const tree = st.tree;
  const nodes = T.mainline(tree);
  if (nodes.length < 2) { $('reviewOut').innerHTML = '<p class="hint">Play or import a game first.</p>'; return; }
  st.reviewing = true;
  $('btnReview').disabled = true;
  $('reviewProg').hidden = false;
  $('reviewTxt').textContent = 'Starting engine…';
  try { await engine.init(); } catch (e) {
    $('reviewTxt').textContent = 'Engine could not start';
    st.reviewing = false; $('btnReview').disabled = false; return;
  }
  const depth = +$('reviewDepth').value;
  let stopped = false;
  $('btnReviewStop').onclick = () => { stopped = true; engine.stop(); };
  for (let i = 0; i < nodes.length && !stopped && st.tree === tree; i++) {
    const n = nodes[i];
    $('reviewBar').style.width = Math.round((i / nodes.length) * 100) + '%';
    $('reviewTxt').textContent = `Move ${Math.ceil(i / 2) || 1} of ${Math.ceil((nodes.length - 1) / 2)}`;
    const t = terminalEval(n);
    if (t) { n.eval = t; continue; }
    if (n.eval && n.eval.best && n.eval.depth >= depth && 'second' in n.eval) continue;
    const res = await engine.search(n.fen, { multipv: 2, depth });
    if (res.cancelled || !res.lines[1]) { if (stopped) break; continue; }
    n.eval = evalOf(res);
  }
  // Second pass: re-check every flagged move deeper, so engine noise is not reported as an error.
  if (!stopped && st.tree === tree) {
    const flagged = nodes.slice(1).filter((n) => { const r = classify(n); return r && r.kind; }); // errors and great/brilliant candidates
    for (let j = 0; j < flagged.length && !stopped; j++) {
      $('reviewTxt').textContent = `Double-checking ${j + 1} of ${flagged.length}`;
      for (const n of [flagged[j].parent, flagged[j]]) {
        if (n.eval && (n.eval.locked || n.eval.depth >= depth + 4)) continue;
        const res = await engine.search(n.fen, { multipv: 2, depth: depth + 4 });
        if (res.cancelled || !res.lines[1]) break;
        n.eval = evalOf(res);
      }
    }
  }
  $('reviewBar').style.width = '100%';
  st.reviewing = false;
  $('btnReview').disabled = false;
  $('reviewProg').hidden = true;
  if (st.tree !== tree) return;
  applyReview(true);
  persist();
  renderReview();
  setNode(st.cur);
};
function renderReview() {
  const nodes = T.mainline(st.tree);
  const reviewed = nodes.slice(1).filter((n) => n.review).length;
  if (!reviewed) { $('reviewOut').innerHTML = ''; $('graph').hidden = !nodes.some((n) => n.eval); drawGraph(); return; }
  const s = summarize(nodes);
  const h = st.tree.headers;
  const name = (c) => escHtml(((c === 'white' ? h.White : h.Black) || '?') === '?' ? (c === 'white' ? 'White' : 'Black') : c === 'white' ? h.White : h.Black);
  const cnt = (k, c) => `<button type="button" class="rv-n" style="color:${KINDS[k].color}" data-k="${k}" data-c="${c}" ${s[c][k] ? 'title="Go to the next one"' : 'disabled'}>${s[c][k]}</button>`;
  const row = (k) => `<div class="rv-row"><span class="rv-label">${KINDS[k].label}</span>${cnt(k, 'white')}<svg class="rv-ic" viewBox="0 0 100 100" aria-hidden="true">${badgeSvg(k)}</svg>${cnt(k, 'black')}</div>`;
  const acc = (c) => (s[c].accuracy == null ? '–' : s[c].accuracy.toFixed(1));
  $('reviewOut').innerHTML = `<div class="rv-card">
    <div class="rv-row rv-head"><span class="rv-label"></span><b>${name('white')}</b><span></span><b>${name('black')}</b></div>
    <div class="rv-row"><span class="rv-label">Accuracy</span><span class="rv-acc rv-w">${acc('white')}</span><span></span><span class="rv-acc rv-b">${acc('black')}</span></div>
    ${st.tree.opening ? `<p class="rv-open"><svg class="rv-ic sm" viewBox="0 0 100 100" aria-hidden="true">${badgeSvg('book')}</svg>${escHtml(st.tree.opening)}</p>` : ''}
    <div class="rv-sep"></div>
    ${ORDER.map(row).join('')}</div>
    <p class="hint">Tap a number to jump to that move (tap again for the next one). Tap the graph to jump anywhere.</p>`;
  $('graph').hidden = false;
  drawGraph();
}
$('reviewOut').addEventListener('click', (e) => {
  const b = e.target.closest('.rv-n');
  if (!b) return;
  const list = T.mainline(st.tree).filter((n) => n.review && n.review.kind === b.dataset.k && n.review.white === (b.dataset.c === 'white'));
  if (!list.length) return;
  const all = T.mainline(st.tree);
  const here = all.indexOf(st.cur);
  const next = list.find((n) => all.indexOf(n) > here) || list[0]; // the next one after the current move, then wrap around
  setNode(next);
  document.querySelector('.stage').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
function drawGraph() {
  const g = $('graph');
  if (g.hidden) return;
  const svg = $('graphSvg');
  const W = svg.clientWidth || 300, H = svg.clientHeight || 120;
  const nodes = T.mainline(st.tree);
  if (nodes.length < 2) { svg.innerHTML = ''; return; }
  const xs = (i) => (i / (nodes.length - 1)) * W;
  let last = 50;
  const pts = nodes.map((n, i) => { if (n.eval) last = winPct(n.eval); return [xs(i), H * (1 - last / 100)]; });
  const area = `M0,${H} ` + pts.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ') + ` L${W},${H} Z`;
  const ci = nodes.indexOf(st.cur);
  const dots = nodes.map((n, i) => n.review && MARKED.includes(n.review.kind) ? `<circle cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="${n.review.kind === 'blunder' || n.review.kind === 'brilliant' ? 4.5 : 3.5}" fill="${KINDS[n.review.kind].color}" stroke="#2b2b2b" stroke-width="1.5"/>` : '').join('');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<path d="${area}" fill="#f4f4f0"/><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#8a8a8a" stroke-dasharray="3 4" stroke-width="1"/>${ci >= 0 ? `<line x1="${xs(ci)}" x2="${xs(ci)}" y1="0" y2="${H}" stroke="#2f8f4e" stroke-width="2"/>` : ''}${dots}`;
}
$('graph').addEventListener('click', (e) => {
  const r = $('graph').getBoundingClientRect();
  const nodes = T.mainline(st.tree);
  const i = Math.round(((e.clientX - r.left) / r.width) * (nodes.length - 1));
  setNode(nodes[Math.max(0, Math.min(nodes.length - 1, i))]);
});
new ResizeObserver(() => drawGraph()).observe($('graph'));

// ---------------- studies ----------------
const chapter = () => st.study && st.study.chapters[st.chIdx];
let persistTimer = null;
function persist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const ch = chapter();
    if (!ch || !st.tree) return;
    ch.pgn = T.toPgn(st.tree);
    ch.review = reviewData();
    st.study.updated = Date.now();
    S.save(st.db);
    if (!$('pane-study').hidden) $('pgnOut').value = T.toPgn(st.tree, { evals: false });
  }, 350);
}
// The review's engine results for the main line (the PGN keeps only the score; the review also needs
// the best and second-best moves), so a reload shows the review without running it again.
function reviewData() {
  const nodes = T.mainline(st.tree);
  if (!nodes.some((n) => n.review)) return null;
  return { line: nodes.slice(1).map((n) => n.uci).join(' '), evals: nodes.map((n) => (n.eval ? [n.eval.cp ?? null, n.eval.mate ?? null, n.eval.depth || 0, n.eval.best || null, n.eval.second ? [n.eval.second.cp ?? null, n.eval.second.mate ?? null] : null] : null)) };
}
function restoreReview(ch) {
  const r = ch.review;
  const nodes = T.mainline(st.tree);
  if (!r || !Array.isArray(r.evals) || r.line !== nodes.slice(1).map((n) => n.uci).join(' ')) return false;
  const num = (x) => (x === null || x === undefined ? undefined : x);
  nodes.forEach((n, i) => {
    const e = r.evals[i];
    if (!e) return;
    n.eval = { cp: num(e[0]), mate: num(e[1]), depth: e[2], best: e[3] || undefined, second: e[4] ? { cp: num(e[4][0]), mate: num(e[4][1]) } : null };
    const t = terminalEval(n);
    if (t) n.eval = t;
  });
  return true;
}
function flushPersist() {
  clearTimeout(persistTimer);
  const ch = chapter();
  if (ch && st.tree) {
    ch.pgn = T.toPgn(st.tree); ch.review = reviewData(); S.save(st.db, true);
    // the store above finishes after the page is gone on a quick reload; this small copy is written at once
    try { localStorage.setItem('fianchetto.pending', JSON.stringify({ studyId: st.study.id, chId: ch.id, pgn: ch.pgn, review: ch.review, t: Date.now() })); } catch (e) { /* fine */ }
  }
}
window.addEventListener('pagehide', flushPersist);
document.addEventListener('visibilitychange', () => document.hidden && flushPersist());

function chapterNameFromTree(tree, i) {
  const h = tree.headers;
  const w = h.White && h.White !== '?' ? h.White : '';
  const b = h.Black && h.Black !== '?' ? h.Black : '';
  if (w || b) return `${w || '?'} – ${b || '?'}`;
  if (h.Event && h.Event !== '?') return h.Event;
  return `Chapter ${i + 1}`;
}

function openStudy(study, chIdx = 0) {
  if (st.study) flushPersist();
  st.tree = null;
  st.study = study;
  st.db.current = { studyId: study.id, chIdx };
  openChapter(chIdx);
}
function openChapter(i) {
  if (st.tree && chapter()) flushPersist();
  engine.stop();
  st.chIdx = Math.max(0, Math.min(i, st.study.chapters.length - 1));
  st.db.current = { studyId: st.study.id, chIdx: st.chIdx };
  const ch = chapter();
  let tree = null;
  try { tree = T.parseGames(ch.pgn)[0]; } catch (e) { tree = null; }
  st.tree = tree || T.newTree();
  for (const n of st.tree.index.values()) if (n.eval && n.eval.mate === 0) Object.assign(n.eval, terminalEval(n) || {});
  if (restoreReview(ch) || (T.mainline(st.tree).slice(1).every((n) => n.eval) && st.tree.root.eval)) applyReview(false);
  st.orientation = ch.orientation || 'white';
  S.save(st.db);
  renderReview();
  setNode(st.tree.root);
  renderStudy();
  if (typeof renderBookLink === 'function') renderBookLink();
}

function renderStudy() {
  const s = st.study;
  const ch = chapter();
  if (document.activeElement !== $('studyName')) $('studyName').value = s.name;
  $('chapters').innerHTML = s.chapters.map((c, i) => `<button type="button" class="chap" data-i="${i}" aria-current="${i === st.chIdx}"><span class="i">${i + 1}</span>${escHtml(c.name)}</button>`).join('');
  const h = st.tree.headers;
  const setv = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v && v !== '?' && v !== '????.??.??' ? v : ''; };
  setv('chapName', ch.name); setv('hWhite', h.White); setv('hBlack', h.Black); setv('hEvent', h.Event); setv('hDate', h.Date);
  $('hResult').value = ['1-0', '0-1', '1/2-1/2'].includes(h.Result) ? h.Result : '*';
  $('pgnOut').value = T.toPgn(st.tree, { evals: false });
  const studies = [...st.db.studies].sort((a, b) => b.updated - a.updated);
  $('library').innerHTML = studies.map((x) => `<button type="button" class="chap" data-sid="${x.id}" aria-current="${x === s}">${escHtml(x.name)}<span class="sub">${x.chapters.length} chapter${x.chapters.length === 1 ? '' : 's'}</span></button>`).join('');
}
$('chapters').addEventListener('click', (e) => { const b = e.target.closest('.chap'); if (b) openChapter(+b.dataset.i); });
$('library').addEventListener('click', (e) => {
  const b = e.target.closest('.chap');
  if (!b) return;
  const s = st.db.studies.find((x) => x.id === b.dataset.sid);
  if (s && s !== st.study) openStudy(s, 0);
});
$('studyName').addEventListener('input', (e) => { st.study.name = e.target.value || 'Untitled study'; S.save(st.db); clearTimeout(renderStudy.t); renderStudy.t = setTimeout(renderStudy, 400); });
$('chapName').addEventListener('input', (e) => { chapter().name = e.target.value || `Chapter ${st.chIdx + 1}`; S.save(st.db); clearTimeout(renderStudy.t); renderStudy.t = setTimeout(renderStudy, 400); });
for (const [id, key] of [['hWhite', 'White'], ['hBlack', 'Black'], ['hEvent', 'Event'], ['hDate', 'Date'], ['hResult', 'Result']]) {
  $(id).addEventListener('input', (e) => { st.tree.headers[key] = e.target.value || '?'; renderPlayers(); persist(); });
}
$('btnNewChap').onclick = () => addChapter(T.newTree());
$('btnChapHere').onclick = () => addChapter(T.newTree(st.cur.fen));
function addChapter(tree) {
  flushPersist();
  const i = st.study.chapters.length;
  st.study.chapters.push(S.newChapter(`Chapter ${i + 1}`, T.toPgn(tree), st.orientation));
  S.save(st.db);
  openChapter(i);
}
let delChapArmed = false;
$('btnDelChap').onclick = () => {
  if (!delChapArmed) { delChapArmed = true; $('btnDelChap').textContent = 'Tap again to delete chapter'; setTimeout(() => { delChapArmed = false; $('btnDelChap').textContent = 'Delete chapter'; }, 2500); return; }
  delChapArmed = false;
  $('btnDelChap').textContent = 'Delete chapter';
  clearTimeout(persistTimer);
  st.study.chapters.splice(st.chIdx, 1);
  if (!st.study.chapters.length) st.study.chapters.push(S.newChapter('Chapter 1', T.toPgn(T.newTree())));
  st.tree = null;
  S.save(st.db);
  openChapter(Math.min(st.chIdx, st.study.chapters.length - 1));
};
$('btnNewStudy').onclick = () => {
  const s = S.newStudy('New study', [S.newChapter('Chapter 1', T.toPgn(T.newTree()))]);
  st.db.studies.push(s);
  openStudy(s);
};
let delStudyArmed = false;
$('btnDelStudy').onclick = () => {
  if (!delStudyArmed) { delStudyArmed = true; $('btnDelStudy').textContent = 'Tap again to delete study'; setTimeout(() => { delStudyArmed = false; $('btnDelStudy').textContent = 'Delete this study'; }, 2500); return; }
  delStudyArmed = false;
  $('btnDelStudy').textContent = 'Delete this study';
  clearTimeout(persistTimer);
  st.db.studies = st.db.studies.filter((x) => x !== st.study);
  st.study = null; st.tree = null;
  if (!st.db.studies.length) st.db.studies.push(S.newStudy('My first study', [S.newChapter('Opera Game', SAMPLE_PGN)]));
  S.save(st.db, true);
  openStudy(st.db.studies[0]);
};

function studyPgn() {
  flushPersist();
  return st.study.chapters.map((c, i) => {
    if (i === st.chIdx) return T.toPgn(st.tree, { evals: false });
    try { const t = T.parseGames(c.pgn)[0]; return t ? T.toPgn(t, { evals: false }) : ''; } catch (e) { return c.pgn; }
  }).join('\n');
}
async function copyText(text, label) {
  try { await navigator.clipboard.writeText(text); $('studyMsg').className = 'msg'; $('studyMsg').textContent = `${label} copied.`; } catch (e) {
    $('pgnOut').value = text; $('pgnOut').select();
    $('studyMsg').className = 'msg'; $('studyMsg').textContent = 'Copy is blocked here. The PGN is selected in the box above: copy it from there.';
  }
}
$('btnCopyChap').onclick = () => copyText(T.toPgn(st.tree, { evals: false }), 'Chapter PGN');
$('btnCopyStudy').onclick = () => copyText(studyPgn(), 'Study PGN');
const framed = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
$('btnDownload').hidden = framed;
$('btnDownload').onclick = () => {
  const blob = new Blob([studyPgn()], { type: 'application/x-chess-pgn' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (st.study.name || 'study').replace(/[^\w\- ]+/g, '').trim() + '.pgn';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// ---------------- import ----------------
const FEN_RE = /^\s*([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+\s+[wb]\b/;
function importText(text, name) {
  const msg = $('importMsg');
  msg.className = 'msg';
  text = text.replace(/^﻿/, '');
  let trees = [];
  if (FEN_RE.test(text) && !/\d+\.\s*[A-Za-z]/.test(text)) {
    const f = text.trim().split(/\s+/);
    const pad = { 2: ['-', '-', '0', '1'], 3: ['-', '0', '1'], 4: ['0', '1'], 5: ['1'] }[f.length] || [];
    try { trees = [T.newTree([...f.slice(0, 6), ...pad].join(' '))]; } catch (e) { msg.className = 'msg err'; msg.textContent = 'That FEN is not a legal position.'; return false; }
  } else {
    try { trees = T.parseGames(text); } catch (e) { trees = []; }
  }
  if (!trees.length) { msg.className = 'msg err'; msg.textContent = 'No games found. Check that the text is PGN or a FEN.'; return false; }
  const MAX = 300;
  const extra = trees.length > MAX ? trees.length - MAX : 0;
  trees = trees.slice(0, MAX);
  const dest = document.querySelector('input[name=dest]:checked').value;
  flushPersist();
  const base = dest === 'add' ? st.study.chapters.length : 0;
  const chapters = trees.map((t, i) => S.newChapter(chapterNameFromTree(t, base + i), T.toPgn(t)));
  if (dest === 'add') {
    st.study.chapters.push(...chapters);
    S.save(st.db);
    openChapter(base);
  } else {
    const s = S.newStudy(name || (trees.length === 1 ? chapters[0].name : 'Imported games'), chapters);
    st.db.studies.push(s);
    openStudy(s);
  }
  msg.textContent = `Imported ${trees.length} game${trees.length === 1 ? '' : 's'}.` + (extra ? ` ${extra} more were skipped (limit ${MAX} per import).` : '');
  selectTab('analysis');
  return true;
}
$('btnImport').onclick = () => { const t = $('importText').value; if (t.trim()) { if (importText(t)) $('importText').value = ''; } else { $('importMsg').className = 'msg err'; $('importMsg').textContent = 'Paste a PGN or FEN first, or choose a file.'; } };
$('btnSample').onclick = () => importText(SAMPLE_PGN, 'Opera Game');
async function importFiles(files) {
  const parts = [];
  for (const f of files) parts.push(await f.text());
  if (parts.length) importText(parts.join('\n\n'), files.length === 1 ? files[0].name.replace(/\.(pgn|txt)$/i, '') : 'Imported games');
}
$('importFile').addEventListener('change', (e) => importFiles([...e.target.files]).then(() => (e.target.value = '')));
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); importFiles([...e.dataTransfer.files]); });

// ---------------- PDF books ----------------
let pdfMod = null;
const loadPdfMod = async () => (pdfMod = pdfMod || (await import('./pdfbook.js')));
const bk = { book: null, name: '', page: 1, pages: null, scanned: [], result: null, symbols: {}, studyId: null };
$('bkLang').insertAdjacentHTML('beforeend', Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${escHtml(v.label)}</option>`).join(''));
// Let the page draw between pages of a long job. Browsers slow timers right down in a tab you are not
// looking at (to once a second, later once a minute), which paused book scans; a message to ourselves
// is not slowed, so use that while the tab is hidden.
const yieldChannel = new MessageChannel();
const yieldWaiting = [];
yieldChannel.port1.onmessage = () => { const r = yieldWaiting.shift(); if (r) r(); };
const yieldUI = () => new Promise((r) => {
  if (document.hidden) { yieldWaiting.push(r); yieldChannel.port2.postMessage(0); }
  else setTimeout(r, 0);
});

async function openBook(file, restored = false) {
  const msg = $('bookMsg');
  msg.className = 'msg';
  msg.textContent = 'Opening ' + file.name + '…';
  try {
    const m = await loadPdfMod();
    bk.book = await m.openPdf(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    msg.className = 'msg err';
    msg.textContent = 'Could not open this file as a PDF' + (e && e.message ? ': ' + e.message : '.');
    return;
  }
  msg.textContent = '';
  bk.key = `book:${file.name}:${file.size}`;
  if (!restored) { // keep the file, so a reload opens it again by itself
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* optional */ }
    IDB.set('lastbook:meta', null);
    IDB.set('lastbook', { name: file.name, file }).then((ok) => {
      if (!ok) { msg.className = 'msg err'; msg.textContent = 'This browser did not let the app keep the book (storage full or blocked), so you will need to open it again after a reload.'; }
    });
  }
  bk.name = (bk.book.title && bk.book.title.length > 3 ? bk.book.title : file.name.replace(/\.pdf$/i, '')).trim();
  bk.pages = null; bk.result = null; bk.symbols = {}; bk.studyId = null;
  $('bookTitle').textContent = bk.name;
  $('bookInfo').textContent = `${bk.book.pages} pages`;
  $('pgCount').textContent = bk.book.pages;
  for (const id of ['pgNum', 'bkFrom', 'bkTo']) $(id).max = bk.book.pages;
  $('bkFrom').value = 1;
  $('bkTo').value = bk.book.pages;
  $('bookResults').innerHTML = '';
  $('bookEmpty').hidden = true;
  $('bookOpen').hidden = false;
  const meta = restored ? await IDB.get('lastbook:meta') : null;
  bk.meta = meta || null;
  await showPage(meta && meta.page ? meta.page : 1);
  renderBookLink();
  if (meta && meta.scan) { // bring back the last "Find games" (pages already read come from storage, so it is quick)
    const sc = meta.scan;
    $('bkFrom').value = sc.from; $('bkTo').value = sc.to; $('bkDiagrams').checked = sc.diagrams;
    if (sc.lang) $('bkLang').value = sc.lang;
    if (sc.split) $('bkSplit').value = sc.split;
    await findGames(true);
  }
}
// remembers the page you were on and the last scan, for the next visit
function saveBookMeta(patch) {
  if (!bk.book) return;
  bk.meta = { ...(bk.meta || {}), ...patch };
  clearTimeout(saveBookMeta.t);
  saveBookMeta.t = setTimeout(() => IDB.set('lastbook:meta', bk.meta), 400);
}
async function showPage(n) {
  if (!bk.book) return;
  n = Math.max(1, Math.min(bk.book.pages, Math.round(+n) || 1));
  bk.page = n;
  saveBookMeta({ page: n });
  $('pgNum').value = n;
  $('pgPrev').disabled = n <= 1;
  $('pgNext').disabled = n >= bk.book.pages;
  renderPageGames();
  if ($('pane-book').hidden) return;
  try { await (await loadPdfMod()).renderPage(bk.book, n, $('pageCanvas')); } catch (e) { /* a page that fails to draw stays blank */ }
  renderPageMarks();
}

// Diagrams on the page shown are tappable: they open their chapter, or read the page if not read yet.
async function pageDiagramsKnown(n) {
  if (bk.diagrams && bk.diagrams.some((d) => d.page === n)) return bk.diagrams.filter((d) => d.page === n);
  const c = bk.key && (await IDB.get(`${bk.key}:v2:p${n}:d`));
  return c ? c.ds.map((d, k) => ({ ...d, local: k })) : null;
}
async function renderPageMarks() {
  const box = $('pageMarks');
  const cv = $('pageCanvas');
  box.innerHTML = '';
  if (!bk.book || $('pane-book').hidden) return;
  const n = bk.page;
  const ds = await pageDiagramsKnown(n);
  if (n !== bk.page) return;
  box.style.width = cv.style.width;
  box.style.height = cv.style.height;
  const W = parseFloat(cv.style.width) || cv.clientWidth, H = parseFloat(cv.style.height) || cv.clientHeight;
  $('pgRead').hidden = ds !== null;
  if (!ds) return;
  box.innerHTML = ds.map((d) => `<button type="button" class="pmark" data-k="${d.local}" style="left:${d.box.x * W}px;top:${d.box.y * H}px;width:${d.box.size * W}px;height:${d.box.size * W}px" aria-label="Open diagram ${d.local + 1} on page ${n}"></button>`).join('');
}
function bookStudy() {
  return (bk.studyId && st.db.studies.find((x) => x.id === bk.studyId)) || [...st.db.studies].reverse().find((x) => bk.key && x.bookKey === bk.key);
}
async function openDiagramAt(n, k) {
  let s = bookStudy();
  if (!s && bk.result) s = makeBookStudy(true);
  const tag = `${n}:${k}`;
  const idx = s ? s.chapters.findIndex((c) => c.pgn.includes(`[BookDiagram "${tag}"]`) || new RegExp(`\\[BookDiagrams "[^"]*\\b${tag}\\b`).test(c.pgn)) : -1;
  if (idx >= 0) {
    if (st.study !== s) openStudy(s, idx); else openChapter(idx);
    selectTab('analysis');
    document.querySelector('.stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  $('bookMsg2').textContent = 'This diagram is not in a study yet: reading this page…';
  await readThisPage(n);
  $('bookMsg2').textContent = '';
  const s2 = bookStudy();
  const i2 = s2 ? s2.chapters.findIndex((c) => c.pgn.includes(`[BookDiagram "${tag}"]`)) : -1;
  if (i2 >= 0) { openStudy(s2, i2); selectTab('analysis'); document.querySelector('.stage').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  else $('bookMsg2').textContent = 'That diagram could not be read as a legal position.';
}
// read one page and add its diagrams and games to the book's study
async function readThisPage(n) {
  $('bkFrom').value = n; $('bkTo').value = n;
  await findGames();
  if (!bk.result || !bk.result.games.length) return;
  let s = bookStudy();
  if (!s) { makeBookStudy(true); return; }
  const have = new Set(s.chapters.map((c) => (c.pgn.match(/\[BookDiagram "([^"]+)"\]/) || [])[1]).filter(Boolean));
  for (const [i, g] of bk.result.games.entries()) {
    const d = g.fromDiagram && bk.diagrams[g.diagram];
    if (d && have.has(`${d.page}:${d.local}`)) continue;
    const h = g.tree.headers;
    if (!h.Event || h.Event === '?') h.Event = bk.name;
    h.BookPage = String(g.firstPage);
    if (d) h.BookDiagram = `${d.page}:${d.local}`;
    s.chapters.push(S.newChapter(gameName(g, i), T.toPgn(g.tree)));
  }
  bk.studyId = s.id;
  S.save(st.db);
}
el_on('pageMarks', (e) => { const b = e.target.closest('.pmark'); if (b) openDiagramAt(bk.page, +b.dataset.k); });
function renderPageGames() {
  const el = $('pageGames');
  if (!bk.result || !bk.result.games.length) { el.innerHTML = ''; return; }
  const here = bk.result.games.map((g, i) => [g, i]).filter(([g]) => g.firstPage <= bk.page && g.lastPage >= bk.page);
  el.innerHTML = here.length ? here.map(([g, i]) => `<button class="btn small" type="button" data-g="${i}">${bk.studyId ? 'Study' : 'Game'} ${i + 1}: ${escHtml(gameName(g, i))}</button>`).join('') : '';
}
el_on('pageGames', (e) => {
  const b = e.target.closest('[data-g]');
  if (b) openFoundGame(+b.dataset.g);
});
function el_on(id, fn) { $(id).addEventListener('click', fn); }
function gameName(g, i) {
  if (!g.fromDiagram) return chapterNameFromTree(g.tree, i);
  const h = g.tree.headers;
  const who = h.White && h.White !== '?' ? `${h.White} – ${h.Black || '?'}, ` : '';
  return `${who}diagram p. ${g.firstPage}`;
}

function openFoundGame(i) {
  let s = bk.studyId && st.db.studies.find((x) => x.id === bk.studyId);
  if (!s && bk.result) s = makeBookStudy(true); // tapping a game makes the study first
  if (s) { if (st.study !== s) openStudy(s, i); else openChapter(i); selectTab('analysis'); document.querySelector('.stage').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
}

async function findGames(restoring = false) {
  if (!bk.book) return;
  const m = await loadPdfMod();
  let from = Math.max(1, +$('bkFrom').value || 1);
  let to = Math.min(bk.book.pages, +$('bkTo').value || bk.book.pages);
  if (to < from) [from, to] = [to, from];
  $('btnFind').disabled = true;
  $('bookProg').hidden = false;
  const pages = [];
  const scanned = [];
  const diagrams = [];
  const withDiagrams = $('bkDiagrams').checked;
  bk.stop = false;
  $('btnStopFind').hidden = false;
  for (let n = from; n <= to && !bk.stop; n++) {
    $('bookBar').style.width = Math.round(((n - from) / (to - from + 1)) * 100) + '%';
    $('bookTxt').textContent = `Reading page ${n} of ${to}` + (diagrams.length ? ` · ${diagrams.length} diagram${diagrams.length === 1 ? '' : 's'}` : '');
    // pages already read (before a reload, or in an earlier scan) come from storage
    const ck = `${bk.key}:v2:p${n}:${withDiagrams ? "d" : "t"}`;
    const cached = await IDB.get(ck);
    let ds = [];
    let text = '';
    if (cached) {
      ds = cached.ds;
      ds.forEach((d, k) => { d.id = diagrams.length; d.local = k; d.used = null; diagrams.push(d); });
      text = cached.text.replace(/⟦D(\d+)⟧/g, (x, k) => `⟦D${ds[+k - cached.base].id}⟧`);
    } else {
      if (withDiagrams) {
        try { ds = await m.pageDiagrams(bk.book, n); } catch (e) { console.warn('diagram reading failed on page', n, e); ds = []; }
        ds.forEach((d, k) => { d.id = diagrams.length; d.local = k; d.used = null; diagrams.push(d); });
      }
      try { text = await m.pageText(bk.book, n, ds); } catch (e) { text = ''; }
      IDB.set(ck, { text, base: ds.length ? ds[0].id : 0, ds: ds.map((d) => ({ ...d, id: undefined })) });
      if (n % 20 === 0) await m.freeMemory(bk.book);
    }
    if (text.replace(/⟦D\d+⟧/g, '').replace(/\s/g, '').length < 30) scanned.push(n);
    pages.push({ page: n, text });
    await yieldUI();
  }
  $('btnStopFind').hidden = true;
  bk.diagrams = diagrams;
  $('bookTxt').textContent = 'Checking the moves…';
  $('bookBar').style.width = '100%';
  await yieldUI();
  bk.pages = pages;
  bk.scanned = scanned;
  saveBookMeta({ scan: { from, to: pages.length ? pages[pages.length - 1].page : to, diagrams: withDiagrams, lang: $('bkLang').value, split: $('bkSplit').value } });
  await runParse();
  renderPageMarks();
  $('bookProg').hidden = true;
  $('btnFind').disabled = false;
}
// reading the moves runs in a worker so the page keeps answering; it falls back to the page itself
let parseWorker = null, parseSeq = 0;
function parseOffThread(pages, opts) {
  try { if (!parseWorker) parseWorker = new Worker(new URL('./parse-worker.js', import.meta.url), { type: 'module' }); } catch (e) { parseWorker = false; }
  if (!parseWorker) return Promise.resolve(parseBook(pages, opts));
  const id = ++parseSeq;
  return new Promise((resolve) => {
    const done = (e) => {
      if (e.data && e.data.id !== id) return;
      parseWorker.removeEventListener('message', done);
      parseWorker.removeEventListener('error', fail);
      resolve(e.data.error ? parseBook(pages, opts) : e.data.result);
    };
    const fail = () => { parseWorker.removeEventListener('message', done); parseWorker = false; resolve(parseBook(pages, opts)); };
    parseWorker.addEventListener('message', done);
    parseWorker.addEventListener('error', fail);
    parseWorker.postMessage({ id, pages, opts });
  });
}
async function runParse() {
  bk.result = await parseOffThread(bk.pages, { lang: $('bkLang').value, split: $('bkSplit').value === 'split', symbols: { ...bk.symbols }, diagrams: bk.diagrams || [] });
  bk.studyId = null;
  renderResults();
  renderPageGames();
}
const pagesList = (arr) => (arr.length > 12 ? arr.slice(0, 12).join(', ') + ` and ${arr.length - 12} more` : arr.join(', '));
function renderResults() {
  const r = bk.result;
  const out = [];
  const total = bk.pages.length;
  const fromDiag = r.games.filter((g) => g.fromDiagram).length;
  out.push(`<p class="msg">Found <b>${r.games.length - fromDiag}</b> game${r.games.length - fromDiag === 1 ? '' : 's'} from move 1 and <b>${fromDiag}</b> position${fromDiag === 1 ? '' : 's'} from diagrams, with <b>${r.moves}</b> legal moves in ${total} page${total === 1 ? '' : 's'}. Notation: ${escHtml(LANGS[r.lang].label)}.</p>`);
  if (r.diagrams && r.diagrams.total) out.push(`<p class="hint">Read ${r.diagrams.total} diagram${r.diagrams.total === 1 ? '' : 's'}: ${r.diagrams.inGame} match the game in progress, ${r.diagrams.fragments} start a new position${r.diagrams.unreadable ? `, ${r.diagrams.unreadable} could not be turned into a legal position` : ''}. Diagram reading can misread a square: if a position looks wrong, fix it with “Edit position”.</p>`);
  if (bk.scanned.length === total && !(r.diagrams && r.diagrams.total)) out.push(`<p class="hint">These pages have no text layer: they are scanned images. Reading them needs text recognition, the next step on the roadmap.</p>`);
  else if (bk.scanned.length) out.push(`<p class="hint">${bk.scanned.length} page${bk.scanned.length === 1 ? ' has' : 's have'} no text (pictures or scans): ${pagesList(bk.scanned)}.</p>`);
  if (r.fragments.length) out.push(`<p class="hint">${r.fragments.length} line${r.fragments.length === 1 ? '' : 's'} start from a diagram instead of move 1 (page ${pagesList(r.fragments.map((f) => f.page))}). Those need diagram reading, coming next.</p>`);
  if (r.unknown.length) {
    const show = (c) => (/[^\x21-\x7E -퟿]/.test(c) ? 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') : c);
    const PN = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' };
    const shared = r.unknown.filter(([, , gss]) => gss === 'mixed');
    const own = r.unknown.filter(([, , gss]) => gss !== 'mixed');
    out.push(`<h3>Piece symbols</h3><p class="hint">This book prints the pieces with its own font, which the PDF does not name. Fianchetto worked out each piece from the legal moves${shared.length ? '; one symbol stands for every piece, so each move was solved from the position' : ''}. Correct a symbol if a game looks wrong, then read again.</p>`);
    if (own.length) out.push(`<div class="symmap">` + own.map(([c, n, gss]) => `<span class="sym">${escHtml(show(c))}</span><select data-sym="${escHtml(c)}" aria-label="Piece for symbol"><option value="">${gss ? 'Auto: ' + PN[gss] : 'Not a piece'} (${n}×)</option>${Object.keys(PN).map((p) => `<option value="${p}"${bk.symbols[c] === p ? ' selected' : ''}>${PN[p]}</option>`).join('')}</select>`).join('') + `</div><div class="row" style="margin-top:8px"><button class="btn small" type="button" id="btnReparse">Read again</button></div>`);
  }
  if (r.games.length) {
    const thumb = (g) => { const d = g.fromDiagram && bk.diagrams && bk.diagrams[g.diagram]; return d && d.thumb ? `<img class="dthumb" src="${d.thumb}" alt="">` : ''; };
    out.push(`<div class="found">` + r.games.map((g, i) => `<button type="button" class="chap" data-gi="${i}"><span class="i">${i + 1}</span>${thumb(g)}${escHtml(gameName(g, i))}<span class="sub">p. ${g.firstPage}${g.lastPage !== g.firstPage ? '–' + g.lastPage : ''} · ${Math.ceil(T.mainline(g.tree).length / 2)} moves</span></button>`).join('') + `</div>`);
    out.push(`<div class="row" style="margin-top:10px"><button class="btn primary" type="button" id="btnMakeStudy">Create study (${Math.min(r.games.length, 300)} chapter${r.games.length === 1 ? '' : 's'})</button></div>`);
  } else if (!bk.scanned.length) {
    out.push(`<p class="hint">No games starting from move 1 were found. Try another notation language, or check that the pages contain move text.</p>`);
  }
  $('bookResults').innerHTML = out.join('');
}
$('bookResults').addEventListener('change', (e) => {
  const sel = e.target.closest('[data-sym]');
  if (sel) { if (sel.value) bk.symbols[sel.dataset.sym] = sel.value; else delete bk.symbols[sel.dataset.sym]; }
});
el_on('bookResults', (e) => {
  if (e.target.closest('#btnReparse')) { runParse(); return; }
  if (e.target.closest('#btnMakeStudy')) { makeBookStudy(); return; }
  const b = e.target.closest('[data-gi]');
  if (b) openFoundGame(+b.dataset.gi);
});
function makeBookStudy(quiet = false) {
  const games = bk.result.games.slice(0, 300);
  flushPersist();
  const chapters = games.map((g, i) => {
    const h = g.tree.headers;
    if (!h.Event || h.Event === '?') h.Event = bk.name;
    h.BookPage = String(g.firstPage);
    const d = g.fromDiagram && bk.diagrams && bk.diagrams[g.diagram];
    if (d) h.BookDiagram = `${d.page}:${d.local}`;
    // diagrams met inside a game are listed too, so tapping them on the page finds this chapter
    const inside = [];
    for (const n of g.tree.index.values()) if (n.diagram !== undefined && n !== g.tree.root && bk.diagrams[n.diagram]) inside.push(`${bk.diagrams[n.diagram].page}:${bk.diagrams[n.diagram].local}`);
    if (inside.length) h.BookDiagrams = inside.join(' ');
    return S.newChapter(gameName(g, i), T.toPgn(g.tree));
  });
  const s = S.newStudy(bk.name, chapters);
  s.bookKey = bk.key;
  st.db.studies.push(s);
  bk.studyId = s.id;
  if (quiet) { S.save(st.db); renderResults(); renderPageGames(); renderPageMarks(); return s; }
  openStudy(s, 0);
  renderResults();
  renderPageGames();
  $('bookResults').insertAdjacentHTML('afterbegin', `<p class="msg"><b>Study “${escHtml(bk.name)}” created.</b> Tap a game to open it.</p>`);
  selectTab('analysis');
  document.querySelector('.stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function renderBookLink() {
  const el = $('bookLink');
  const p = st.tree && st.tree.headers.BookPage;
  if (!p) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = bk.book ? `From the book, page ${escHtml(p)}. <button type="button" id="goBookPage">Show the page</button>` : `From a book, page ${escHtml(p)}. Open the PDF in the Book tab to read along.`;
  const b = $('goBookPage');
  if (b) b.onclick = () => { selectTab('book'); showPage(+p); document.querySelector('.side').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
}
$('bookFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) openBook(f); e.target.value = ''; });
const bdrop = $('bookDrop');
bdrop.addEventListener('dragover', (e) => { e.preventDefault(); bdrop.classList.add('over'); });
bdrop.addEventListener('dragleave', () => bdrop.classList.remove('over'));
bdrop.addEventListener('drop', (e) => { e.preventDefault(); bdrop.classList.remove('over'); const f = [...e.dataTransfer.files].find((x) => /pdf$/i.test(x.type) || /\.pdf$/i.test(x.name)); if (f) openBook(f); });
$('pgPrev').onclick = () => showPage(bk.page - 1);
$('pgNext').onclick = () => showPage(bk.page + 1);
$('pgNum').addEventListener('change', (e) => showPage(e.target.value));
$('btnFind').onclick = () => findGames();
$('pgRead').onclick = async () => { $('pgRead').disabled = true; await readThisPage(bk.page); $('pgRead').disabled = false; renderPageMarks(); };
$('btnStopFind').onclick = () => { bk.stop = true; };
$('bookClose').onclick = () => { bk.book = null; bk.result = null; bk.meta = null; IDB.set('lastbook', null); IDB.set('lastbook:meta', null); $('bookOpen').hidden = true; $('bookEmpty').hidden = false; $('bookReopen').hidden = true; renderBookLink(); };
// open the last book again after a reload, with its page and its last scan
IDB.get('lastbook').then((v) => {
  if (!v || !v.file || bk.book) return;
  bk.meta = null;
  const b = $('bookReopen');
  b.textContent = `Opening “${v.name}”…`;
  b.hidden = false;
  b.onclick = null;
  openBook(v.file, true).then(() => {
    if (bk.book) { b.hidden = true; return; }
    b.textContent = `Reopen “${v.name}”`; // it could not be opened by itself: let the user try
    b.onclick = () => { b.hidden = true; openBook(v.file, true); };
  });
});
let pageRo = null;
// Redraw the page only when the viewer's width really changes. Drawing the page changes its height,
// which can show or hide a scroll bar; reacting to that made the page redraw over and over (flicker).
let pageW = 0;
pageRo = new ResizeObserver((entries) => {
  const w = Math.round(entries[0].contentRect.width);
  if (!w || Math.abs(w - pageW) < 24) return;
  pageW = w;
  if (bk.book && !$('pane-book').hidden) { clearTimeout(pageRo.t); pageRo.t = setTimeout(() => showPage(bk.page), 200); }
});
pageRo.observe($('pageview'));

// ---------------- tabs ----------------
function selectTab(name) {
  for (const t of TABS) {
    $('tab-' + t).setAttribute('aria-selected', t === name);
    $('pane-' + t).hidden = t !== name;
  }
  if (name === 'study') renderStudy();
  if (name === 'book' && bk.book) showPage(bk.page);
  if (name === 'classes') CL.shown();
  if (name === 'analysis') drawGraph();
  saveView();
}
const TABS = ['analysis', 'study', 'book', 'import', 'classes'];
for (const t of TABS) $('tab-' + t).onclick = () => selectTab(t);
$('hdrStudy').onclick = () => { selectTab('study'); document.querySelector('.side').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
$('hdrClasses').onclick = () => { selectTab('classes'); document.querySelector('.side').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
$('hdrBook').onclick = () => { selectTab('book'); document.querySelector('.side').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
$('hdrImport').onclick = () => { selectTab('import'); document.querySelector('.side').scrollIntoView({ behavior: 'smooth', block: 'start' }); };

// ---------------- offline website ----------------
// Only for the website (https, not inside Claude's viewer or the native app shells).
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !framed && !window.Capacitor && !window.__TAURI_INTERNALS__) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline mode unavailable */ });
}

// ---------------- classes ----------------
CL.init({
  $, escHtml, T, cg, st, selectTab,
  inClaude: framed && /claude/.test(document.referrer + location.hostname + (location.ancestorOrigins ? [...location.ancestorOrigins].join() : '')),
  enterSolve: () => {
    if (st.engineOn) $('engineToggle').click();
    selectTab('analysis');
    document.querySelector('.stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  leaveSolve: () => { syncBoard(); renderEvalBar(); selectTab('classes'); },
});
$('solveBar').addEventListener('click', CL.solveBarClick);
$('solvePanel').addEventListener('click', CL.solveBarClick);

// ---------------- start ----------------
// ---------- themes ----------
let theme = TH.load();
TH.apply(theme);
function renderThemes() {
  const sw = (group, id, inner, name) => `<button type="button" class="sw" data-g="${group}" data-v="${id}" aria-pressed="${theme[group] === id}">${inner}<span>${escHtml(name)}</span></button>`;
  const pc = (set, code) => `<img alt="" src="${TH.pieceUrl(set, code)}" onerror="this.closest('.sw').hidden=true">`;
  $('themeBody').innerHTML = `<h3>Appearance</h3><div class="seg">${TH.APPEARANCE.map(([id, n]) => `<button type="button" data-g="appearance" data-v="${id}" aria-pressed="${theme.appearance === id}">${n}</button>`).join('')}</div>
  <h3>App colour</h3><div class="swatches">${Object.entries(TH.APP_COLOURS).map(([id, c]) => sw('app', id, `<span class="dot" style="background:${c.felt}"></span>`, c.name)).join('')}</div>
  <h3>Board</h3><div class="swatches">${Object.entries(TH.BOARDS).map(([id, b]) => sw('board', id, `<span class="mini" style="--l:${b.light};--d:${b.dark}"></span>`, b.name)).join('')}</div>
  <h3>Pieces</h3><div class="swatches" id="pieceSwatches">${Object.entries(TH.PIECES).map(([id, n]) => sw('pieces', id, `<span class="pcs">${pc(id, 'wN')}${pc(id, 'bQ')}</span>`, n)).join('')}</div>`;
  // this copy of the app may come without the piece pictures (the copy inside Claude): say so
  const probe = new Image();
  probe.onerror = () => { const el = $('pieceSwatches'); if (el) el.outerHTML = '<p class="hint">Other piece sets are in the website and app versions (3assan.github.io/Chessstudy). This copy has the classic pieces only.</p>'; };
  probe.src = TH.pieceUrl('cburnett', 'wN');
}
$('hdrTheme').onclick = () => { renderThemes(); $('themeSheet').hidden = false; };
$('themeClose').onclick = () => { $('themeSheet').hidden = true; };
$('themeSheet').addEventListener('click', (e) => {
  if (e.target === $('themeSheet')) { $('themeSheet').hidden = true; return; }
  const b = e.target.closest('[data-g]');
  if (!b) return;
  theme = { ...theme, [b.dataset.g]: b.dataset.v };
  TH.save(theme); TH.apply(theme);
  // only move the selection: redrawing the panel reloaded the piece pictures, which changed its height
  // for a moment and made it jump (and lost the scroll position)
  for (const x of $('themeSheet').querySelectorAll(`[data-g="${b.dataset.g}"]`)) x.setAttribute('aria-pressed', x === b);
  cg.redrawAll();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('themeSheet').hidden) $('themeSheet').hidden = true; });

function toast(msg) {
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = msg;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 8000);
}
(async function start() {
  S.setOnError(() => toast('Could not save on this device (storage full or blocked). Export your studies as PGN to keep them.'));
  st.db = await S.loadAll();
  const db = st.db;
  // a chapter saved as the page closed (see flushPersist) wins over the stored copy
  try {
    const p = JSON.parse(localStorage.getItem('fianchetto.pending') || 'null');
    const ch = p && db.studies.find((x) => x.id === p.studyId)?.chapters.find((c) => c.id === p.chId);
    if (ch) { ch.pgn = p.pgn; ch.review = p.review; S.save(db); }
    localStorage.removeItem('fianchetto.pending');
  } catch (e) { /* fine */ }
  if (!db.studies.length) db.studies.push(S.newStudy('My first study', [S.newChapter('Opera Game', SAMPLE_PGN)]));
  const cur = db.current && db.studies.find((s) => s.id === db.current.studyId);
  const v = readView();
  openStudy(cur || db.studies[0], cur ? db.current.chIdx : 0);
  // back to the move and tab you were on
  if (v && st.study.id === v.studyId && st.chIdx === v.chIdx && Array.isArray(v.path)) {
    let n = st.tree.root;
    for (const i of v.path) { if (!n.children[i]) break; n = n.children[i]; }
    if (n !== st.tree.root) setNode(n);
  }
  if (v && TABS.includes(v.tab) && v.tab !== 'analysis' && !location.hash.startsWith('#join-')) selectTab(v.tab);
  if (v && v.scroll) requestAnimationFrame(() => window.scrollTo(0, v.scroll));
})();
window.addEventListener('scroll', () => saveView(), { passive: true });
