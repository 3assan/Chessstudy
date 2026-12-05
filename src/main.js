import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';
import './style.css';
import { Chessground } from 'chessground';
import { chessgroundDests } from 'chessops/compat';
import * as T from './tree.js';
import { Engine } from './engine.js';
import * as S from './storage.js';
import { winPct, evalText, classify, summarize, KINDS } from './review.js';
import { SAMPLE_PGN } from './sample.js';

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
window.fianchetto = st; // handy for debugging in the console

// ---------------- board ----------------
const cg = Chessground($('board'), {
  coordinates: true,
  animation: { enabled: true, duration: 180 },
  movable: { free: false, color: 'white', showDests: true, events: { after: onBoardMove } },
  draggable: { showGhost: true },
  highlight: { lastMove: true, check: true },
  drawable: { enabled: true, onChange: (shapes) => { if (st.cur) { st.cur.shapes = shapes.map((s) => ({ orig: s.orig, dest: s.dest, brush: s.brush })); persist(); } } },
});
new ResizeObserver(() => cg.redrawAll()).observe(document.querySelector('.board-wrap'));

function onBoardMove(orig, dest) {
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
function setNode(n) {
  st.cur = n;
  st.lines = {};
  syncBoard();
  renderMoves();
  renderAnnot();
  renderEvalBar();
  drawGraph();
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
  if (n.review && n.review.kind) cls.push(n.review.kind);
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
  if (r && r.kind && r.best && n.parent) {
    const san = T.sanOf(n.parent.fen, r.best);
    best.innerHTML = `<b>${KINDS[r.kind].label}.</b> Best was <button type="button" id="playBest">${escHtml(san)}</button> (win chance −${Math.round(r.loss)}%)`;
    $('playBest').onclick = () => { const c = T.playUci(st.tree, n.parent, r.best); if (c) { setNode(c); persist(); } };
  } else best.textContent = '';
}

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

// ---------------- game review ----------------
function terminalEval(node) {
  const pos = T.posOf(node);
  if (pos.isCheckmate()) return { mate: 0, w: pos.turn === 'white' ? 'black' : 'white', depth: 99, locked: true };
  if (pos.isEnd()) return { cp: 0, depth: 99, locked: true };
  return null;
}
function applyReview(addNags) {
  for (const n of T.mainline(st.tree).slice(1)) {
    n.review = classify(n);
    if (addNags && n.review && n.review.kind && !n.nags.some((g) => T.MOVE_NAGS.includes(g))) n.nags.push(KINDS[n.review.kind].nag);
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
    if (n.eval && n.eval.best && n.eval.depth >= depth) continue;
    const res = await engine.search(n.fen, { multipv: 1, depth });
    if (res.cancelled || !res.lines[1]) { if (stopped) break; continue; }
    const L = res.lines[1];
    n.eval = { cp: L.cp, mate: L.mate, depth: L.depth, best: res.best };
  }
  // Second pass: re-check every flagged move deeper, so engine noise is not reported as an error.
  if (!stopped && st.tree === tree) {
    const flagged = nodes.slice(1).filter((n) => { const r = classify(n); return r && r.kind; });
    for (let j = 0; j < flagged.length && !stopped; j++) {
      $('reviewTxt').textContent = `Double-checking ${j + 1} of ${flagged.length}`;
      for (const n of [flagged[j].parent, flagged[j]]) {
        if (n.eval && (n.eval.locked || n.eval.depth >= depth + 4)) continue;
        const res = await engine.search(n.fen, { multipv: 1, depth: depth + 4 });
        if (res.cancelled || !res.lines[1]) break;
        n.eval = { cp: res.lines[1].cp, mate: res.lines[1].mate, depth: res.lines[1].depth, best: res.best };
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
  const row = (label, k, cls = '') => `<tr><td>${label}</td><td class="${cls}">${s.white[k] ?? '–'}</td><td class="${cls}">${s.black[k] ?? '–'}</td></tr>`;
  $('reviewOut').innerHTML = `<table class="summary"><thead><tr><th></th><th>${name('white')}</th><th>${name('black')}</th></tr></thead><tbody>
    ${row('Accuracy %', 'accuracy')}${row('Inaccuracies ?!', 'inaccuracy')}${row('Mistakes ?', 'mistake')}${row('Blunders ??', 'blunder', 'b')}</tbody></table>
    <p class="hint">Tap a move marked ?, ?! or ?? to see the better move. Tap the graph to jump.</p>`;
  $('graph').hidden = false;
  drawGraph();
}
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
  const dots = nodes.map((n, i) => n.review && n.review.kind ? `<circle cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="${n.review.kind === 'blunder' ? 4.5 : 3.5}" fill="${n.review.kind === 'blunder' ? '#e2572f' : n.review.kind === 'mistake' ? '#e07a2c' : '#d99a1e'}" stroke="#2b2b2b" stroke-width="1.5"/>` : '').join('');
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
    st.study.updated = Date.now();
    S.save(st.db);
    if (!$('pane-study').hidden) $('pgnOut').value = T.toPgn(st.tree, { evals: false });
  }, 350);
}
function flushPersist() {
  clearTimeout(persistTimer);
  const ch = chapter();
  if (ch && st.tree) { ch.pgn = T.toPgn(st.tree); S.save(st.db, true); }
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
  if (T.mainline(st.tree).slice(1).every((n) => n.eval) && st.tree.root.eval) applyReview(false);
  st.orientation = ch.orientation || 'white';
  S.save(st.db);
  renderReview();
  setNode(st.tree.root);
  renderStudy();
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

// ---------------- tabs ----------------
function selectTab(name) {
  for (const t of ['analysis', 'study', 'import']) {
    $('tab-' + t).setAttribute('aria-selected', t === name);
    $('pane-' + t).hidden = t !== name;
  }
  if (name === 'study') renderStudy();
  if (name === 'analysis') drawGraph();
}
for (const t of ['analysis', 'study', 'import']) $('tab-' + t).onclick = () => selectTab(t);
$('hdrStudy').onclick = () => { selectTab('study'); document.querySelector('.side').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
$('hdrImport').onclick = () => { selectTab('import'); document.querySelector('.side').scrollIntoView({ behavior: 'smooth', block: 'start' }); };

// ---------------- start ----------------
(function start() {
  const db = st.db;
  if (!db.studies.length) db.studies.push(S.newStudy('My first study', [S.newChapter('Opera Game', SAMPLE_PGN)]));
  const cur = db.current && db.studies.find((s) => s.id === db.current.studyId);
  openStudy(cur || db.studies[0], cur ? db.current.chIdx : 0);
})();
