// Classes tab: teachers set puzzle homework, students solve it on the board, results and a leaderboard.
import * as C from './cloud.js';
import { xlsxBlob, download } from './xlsx.js';
import { chessgroundDests } from 'chessops/compat';

let X; // app context from main.js
const cs = { session: null, profile: null, classes: [], cur: null, view: 'home', draft: null, solve: null, data: {} };
const fmtTime = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

export function init(ctx) {
  X = ctx;
  const pane = X.$('pane-classes');
  pane.addEventListener('click', onClick);
  pane.addEventListener('submit', onSubmit);
  if (!C.configured() || X.inClaude) return;
  // a join link (#join-CODE) opens the Classes tab
  const m = location.hash.match(/^#join-([A-Za-z0-9]{6})$/);
  if (m) cs.pendingJoin = m[1].toUpperCase();
  C.onAuth((s) => { const was = !!cs.session; cs.session = s; if (!!s !== was) refresh(); });
  C.session().then((s) => { cs.session = s; if (cs.pendingJoin) X.selectTab('classes'); refresh(); }).catch(() => {});
}
export function shown() { render(); }

async function refresh() {
  try {
    if (cs.session) {
      cs.profile = await C.myProfile();
      if (cs.pendingJoin && cs.profile) { const code = cs.pendingJoin; cs.pendingJoin = null; history.replaceState(null, '', location.pathname); await C.joinClass(code).then(() => note(`Joined the class.`)).catch((e) => note(e.message, true)); }
      cs.classes = await C.myClasses();
      // reopen the class you had open before a reload
      const last = (() => { try { return localStorage.getItem('fianchetto.class'); } catch (e) { return null; } })();
      if (last && !cs.cur && cs.classes.some((c) => c.id === last)) return openClass(last);
    }
  } catch (e) { note(e.message, true); }
  render();
}
function rememberClass(id) { try { if (id) localStorage.setItem('fianchetto.class', id); else localStorage.removeItem('fianchetto.class'); } catch (e) { /* private mode */ } }
function note(msg, err) {
  cs.msg = { msg, err };
  render();
  if (cs.solve) panel();
  if (!err) setTimeout(() => { if (cs.msg && cs.msg.msg === msg) { cs.msg = null; render(); } }, 6000); // errors stay until the next action
}

// ---------- rendering ----------
function render() {
  const el = X.$('pane-classes');
  if (!el || el.hidden) return;
  const e = X.escHtml;
  let h = cs.msg ? `<p class="msg ${cs.msg.err ? 'err' : ''}">${e(cs.msg.msg)}</p>` : '';
  if (!C.configured()) { el.innerHTML = `<h3>Classes</h3><p class="hint">Classes need the online database, which is not set up in this copy of the app. Use the website version, or see the README to connect your own Supabase project.</p>`; return; }
  if (X.inClaude) { el.innerHTML = `<h3>Classes</h3><p class="hint">Classes need an online connection that this preview inside Claude does not allow. Open the website version to use them: <a href="https://3assan.github.io/Chessstudy/">3assan.github.io/Chessstudy</a>.</p>`; return; }
  if (!cs.session) { el.innerHTML = h + signInHtml(); return; }
  const p = cs.profile || { display_name: '', role: 'student' };
  h += `<div class="row cl-head"><b>${e(p.display_name || cs.session.user.email)}</b><span class="tag">${p.role === 'teacher' ? 'Teacher' : 'Student'}</span><button class="btn small" type="button" data-a="profile">Profile</button><button class="btn small" type="button" data-a="signout">Sign out</button></div>`;
  if (cs.view === 'profile' || !p.display_name) h += profileHtml(p);
  else if (cs.view === 'student' && cs.cur && cs.data.loaded) h += studentHtml(cs.stu);
  else if (cs.view === 'class' && cs.cur) h += classHtml();
  else if (cs.view === 'new' && cs.cur) h += draftHtml();
  else h += homeHtml(p);
  el.innerHTML = h;
}
function signInHtml() {
  return `<h3>Classes</h3>
  <p class="hint">Teachers set puzzle homework from any position, study or book diagram; students solve it on the board, and the teacher sees who solved what, how long it took and which wrong moves were tried.</p>
  <form class="cl-form" data-f="link"><label class="fld">Email<input type="email" name="email" required autocomplete="email"></label>
  <button class="btn primary" type="submit">Email me a sign-in link</button></form>
  <details class="cl-more"><summary>Use a password instead</summary>
  <form class="cl-form" data-f="password"><label class="fld">Email<input type="email" name="email" required autocomplete="email"></label>
  <label class="fld">Password<input type="password" name="password" required minlength="8" autocomplete="current-password"></label>
  <label class="fld">Your name (new accounts)<input type="text" name="name" autocomplete="name"></label>
  <div class="row"><button class="btn primary" type="submit" name="act" value="in">Sign in</button><button class="btn" type="submit" name="act" value="up">Create account</button></div></form></details>
  <div class="row" style="margin-top:10px"><button class="btn" type="button" data-a="google">Continue with Google</button></div>`;
}
function profileHtml(p) {
  return `<h3>Your profile</h3><form class="cl-form" data-f="profile">
  <label class="fld">Name shown to your class<input type="text" name="name" required maxlength="60" value="${X.escHtml(p.display_name || '')}"></label>
  <div class="radio"><label><input type="radio" name="role" value="student" ${p.role !== 'teacher' ? 'checked' : ''}> I'm a student</label><label><input type="radio" name="role" value="teacher" ${p.role === 'teacher' ? 'checked' : ''}> I'm a teacher</label></div>
  <button class="btn primary" type="submit">Save</button></form>`;
}
function homeHtml(p) {
  const e = X.escHtml;
  let h = '';
  if (p.role === 'teacher') {
    h += `<h3>Your classes</h3><div class="chapters">${cs.classes.filter((c) => c.teacher_id === p.id).map((c) => `<button class="chap" type="button" data-a="open" data-id="${c.id}">${e(c.name)}<span class="sub">code ${e(c.join_code)}</span></button>`).join('') || '<p class="hint">No classes yet.</p>'}</div>
    <form class="row cl-form" data-f="newclass" style="margin-top:8px"><input type="text" name="name" placeholder="New class name" required maxlength="80"><button class="btn" type="submit">Create class</button></form>`;
  }
  const joined = cs.classes.filter((c) => c.teacher_id !== p.id);
  h += `<h3>${p.role === 'teacher' ? 'Classes you joined' : 'Your classes'}</h3><div class="chapters">${joined.map((c) => `<button class="chap" type="button" data-a="open" data-id="${c.id}">${e(c.name)}</button>`).join('') || '<p class="hint">Ask your teacher for the class code or link.</p>'}</div>
  <form class="row cl-form" data-f="join" style="margin-top:8px"><input type="text" name="code" placeholder="Class code (6 letters)" required maxlength="6" autocapitalize="characters"><button class="btn" type="submit">Join</button></form>`;
  return h;
}
const isTeacher = () => cs.cur && cs.profile && cs.cur.teacher_id === cs.profile.id;
function classHtml() {
  const e = X.escHtml;
  const c = cs.cur, d = cs.data;
  let h = `<div class="row" style="margin-top:6px"><button class="btn small" type="button" data-a="home">‹ All classes</button><b style="margin-left:4px">${e(c.name)}</b></div>`;
  if (isTeacher()) {
    const link = `${location.origin}${location.pathname}#join-${c.join_code}`;
    h += `<p class="hint">Students join with code <b>${e(c.join_code)}</b> or this link: <span class="mono">${e(link)}</span> <button class="btn small" type="button" data-a="copylink" data-link="${e(link)}">Copy</button></p>`;
  }
  if (!d.loaded) return h + '<p class="hint">Loading…</p>';
  // homework
  h += `<h3>Homework</h3>`;
  if (isTeacher()) h += `<div class="row"><button class="btn primary small" type="button" data-a="new">New homework</button>${(d.assignments || []).length ? '<button class="btn small" type="button" data-a="xl" data-what="all">Download all results (Excel)</button>' : ''}</div>`;
  const att = d.attempts || [];
  const me = cs.profile.id;
  h += (d.assignments || []).map((a) => {
    const pzs = (a.assignment_puzzles || []).sort((x, y) => x.position - y.position).map((ap) => ap.puzzles).filter(Boolean);
    const mine = att.filter((t) => t.assignment_id === a.id && t.student_id === me && t.solved).length;
    const due = a.due_at ? `due ${fmtDate(a.due_at)}` : '';
    let row = `<div class="hw"><div class="row"><b>${e(a.title)}</b>${isTeacher() ? '' : dueTag(a, pzs.length && mine === pzs.length)}<span class="sub">${pzs.length} puzzle${pzs.length === 1 ? '' : 's'}${due ? ' · ' + e(due) : ''}</span></div>`;
    if (a.note) row += `<p class="hint">${e(a.note)}</p>`;
    if (isTeacher()) row += progressGrid(a, pzs, att.filter((t) => t.assignment_id === a.id)) + `<div class="row"><button class="btn small" type="button" data-a="try" data-id="${a.id}">Try it</button><button class="btn small" type="button" data-a="xl" data-what="hw" data-id="${a.id}">Download Excel</button><button class="btn small danger" type="button" data-a="delhw" data-id="${a.id}">Delete</button></div>`;
    else row += `<div class="row"><span class="sub">${mine} of ${pzs.length} solved</span><button class="btn small primary" type="button" data-a="solve" data-id="${a.id}">${mine === pzs.length && pzs.length ? 'Review' : mine ? 'Continue' : 'Start'}</button></div>`;
    return row + '</div>';
  }).join('') || '<p class="hint">No homework yet.</p>';
  // leaderboard
  h += `<h3>Leaderboard</h3><table class="summary"><thead><tr><th>Student</th><th>Points</th><th>This week</th><th>Solved</th><th>Streak</th></tr></thead><tbody>${(d.board || []).map((r, i) => `<tr><td>${i + 1}. ${isTeacher() ? nameLink(r.student_id, r.display_name) : e(r.display_name || '?')}</td><td>${r.points}</td><td>${r.week_points}</td><td>${r.solved}</td><td>${r.streak ? r.streak + ' day' + (r.streak === 1 ? '' : 's') : '–'}</td></tr>`).join('') || '<tr><td colspan="5">No students yet.</td></tr>'}</tbody></table><p class="hint">3 points for a puzzle solved with no mistakes, 2 after a mistake, 1 with a hint. A streak counts days in a row with a solved puzzle.</p>`;
  if (isTeacher()) h += `<h3>Students</h3><p class="hint">Tap a name to see that student's full report.</p><div class="chapters">${(d.members || []).map((m) => `<div class="chap">${nameLink(m.student_id, m.profiles && m.profiles.display_name)}<span class="sub">joined ${fmtDate(m.joined_at)}</span><button class="btn small danger" type="button" data-a="kick" data-id="${m.student_id}">Remove</button></div>`).join('') || '<p class="hint">Nobody has joined yet: share the code or link.</p>'}</div>
    <div class="row" style="margin-top:10px"><button class="btn small danger" type="button" data-a="delclass">Delete class</button></div>`;
  else h += `<div class="row" style="margin-top:10px"><button class="btn small" type="button" data-a="leave">Leave class</button></div>`;
  return h;
}
// one student's report: every homework of this class, puzzle by puzzle
// ---------- due dates ----------
const isLate = (a, t) => !!(a.due_at && t && t.finished_at && t.finished_at > a.due_at);
function dueTag(a, complete) {
  if (!a.due_at) return '';
  const left = new Date(a.due_at) - Date.now();
  if (complete) return '';
  if (left < 0) return '<span class="tag bad">Overdue</span>';
  if (left < 48 * 3600e3) return `<span class="tag warn">Due ${left < 3600e3 ? 'within the hour' : 'in ' + Math.ceil(left / 3600e3) + ' h'}</span>`;
  return '';
}

// ---------- Excel export ----------
const pzList = (a) => (a.assignment_puzzles || []).sort((x, y) => x.position - y.position).map((ap) => ap.puzzles).filter(Boolean);
const studentName = (sid) => {
  const m = (cs.data.members || []).find((x) => x.student_id === sid);
  return (m && m.profiles && m.profiles.display_name) || (cs.data.board || []).find((r) => r.student_id === sid)?.display_name || '?';
};
function exportRows(assignments, studentIds) {
  const xd = (d) => (d ? new Date(d).toLocaleString() : '');
  const rows = [['Homework', 'Due', 'Student', '#', 'Puzzle', 'Result', 'Time (seconds)', 'Wrong moves', 'Number of wrong moves', 'Hints', 'Started', 'Finished', 'Late']];
  for (const a of assignments) {
    const pzs = pzList(a);
    for (const sid of studentIds) {
      pzs.forEach((p, i) => {
        const t = (cs.data.attempts || []).find((x) => x.assignment_id === a.id && x.puzzle_id === p.id && x.student_id === sid);
        const res = !t ? 'Not started' : !t.finished_at ? 'Opened' : t.solved ? (t.wrong_moves.length || t.hints ? 'Solved' : 'Solved first try') : 'Gave up';
        rows.push([a.title, xd(a.due_at), studentName(sid), i + 1, p.title || '', res, t && t.finished_at ? Math.round(t.time_ms / 100) / 10 : '',
          t ? t.wrong_moves.join(', ') : '', t ? t.wrong_moves.length : '', t ? t.hints || 0 : '', t ? xd(t.started_at) : '', t ? xd(t.finished_at) : '', isLate(a, t) ? 'Late' : '']);
      });
    }
  }
  return rows;
}
const WIDTHS = [24, 18, 20, 4, 28, 16, 14, 22, 10, 7, 20, 20, 7];
function exportXlsx(what, id) {
  const d = cs.data;
  const all = (d.members || []).map((m) => m.student_id);
  const safe = (x) => x.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/ +/g, ' ').trim().slice(0, 60) || 'results';
  let rows, file;
  if (what === 'hw') { const a = d.assignments.find((x) => x.id === id); rows = exportRows([a], all); file = `${cs.cur.name} - ${a.title}`; }
  else if (what === 'student') { rows = exportRows(d.assignments || [], [id]); file = `${cs.cur.name} - ${studentName(id)}`; }
  else { rows = exportRows(d.assignments || [], all); file = `${cs.cur.name} - all results`; }
  if (rows.length < 2) return note('Nothing to export yet.', true);
  download(xlsxBlob('Results', rows, WIDTHS), safe(file) + '.xlsx');
}

const nameLink = (id, name) => `<button class="link" type="button" data-a="student" data-id="${X.escHtml(id)}">${X.escHtml(name || '?')}</button>`;
function studentHtml(sid) {
  const e = X.escHtml;
  const d = cs.data;
  const m = (d.members || []).find((x) => x.student_id === sid);
  const name = (m && m.profiles && m.profiles.display_name) || (d.board || []).find((r) => r.student_id === sid)?.display_name || 'Student';
  const b = (d.board || []).find((r) => r.student_id === sid) || {};
  const att = (d.attempts || []).filter((t) => t.student_id === sid);
  const done = att.filter((t) => t.finished_at);
  const solved = done.filter((t) => t.solved);
  const clean = solved.filter((t) => !t.wrong_moves.length && !t.hints);
  const solvedTime = solved.reduce((s, t) => s + t.time_ms, 0);
  const assigned = (d.assignments || []).reduce((n, a) => n + (a.assignment_puzzles || []).length, 0);
  const last = done.reduce((x, t) => (!x || t.finished_at > x ? t.finished_at : x), null);
  const pct = (n, of) => (of ? Math.round((100 * n) / of) + '%' : '–');
  let h = `<div class="row" style="margin-top:6px"><button class="btn small" type="button" data-a="back">‹ ${e(cs.cur.name)}</button><b style="margin-left:4px">${e(name)}</b><button class="btn small" type="button" data-a="xl" data-what="student" data-id="${e(sid)}">Download Excel</button></div>
  <table class="summary"><tbody>
  <tr><td>Puzzles solved</td><td><b>${solved.length}</b> of ${assigned} assigned (${pct(solved.length, assigned)})</td></tr>
  <tr><td>Solved first try</td><td>${clean.length} (${pct(clean.length, solved.length)} of solved)</td></tr>
  <tr><td>Gave up / shown solution</td><td>${done.length - solved.length}</td></tr>
  <tr><td>Average time per solved puzzle</td><td>${solved.length ? fmtTime(solvedTime / solved.length) : '–'}</td></tr>
  <tr><td>Wrong moves · hints</td><td>${att.reduce((s, t) => s + t.wrong_moves.length, 0)} · ${att.reduce((s, t) => s + (t.hints || 0), 0)}</td></tr>
  <tr><td>Points · this week · streak</td><td>${b.points ?? 0} · ${b.week_points ?? 0} · ${b.streak ? b.streak + ' day' + (b.streak === 1 ? '' : 's') : '–'}</td></tr>
  <tr><td>Last active</td><td>${last ? fmtDate(last) : 'not yet'}</td></tr>
  </tbody></table>`;
  h += (d.assignments || []).map((a) => {
    const pzs = (a.assignment_puzzles || []).sort((x, y) => x.position - y.position).map((ap) => ap.puzzles).filter(Boolean);
    const mine = att.filter((t) => t.assignment_id === a.id);
    const ok = mine.filter((t) => t.solved).length;
    return `<div class="hw"><div class="row"><b>${e(a.title)}</b>${dueTag(a, pzs.length && ok === pzs.length)}<span class="sub">${ok}/${pzs.length} solved${a.due_at ? ' · due ' + e(fmtDate(a.due_at)) : ''}</span></div>
    <table class="pgrid"><thead><tr><th>Puzzle</th><th>Result</th><th>Time</th><th>Wrong moves</th><th>Hints</th><th>Date</th></tr></thead><tbody>${pzs.map((p, i) => {
      const t = mine.find((x) => x.puzzle_id === p.id);
      const res = !t ? '<td class="pg-none">not started</td>' : !t.finished_at ? '<td class="pg-open">opened</td>' : t.solved ? `<td class="${t.wrong_moves.length || t.hints ? 'pg-ok2' : 'pg-ok'}">✓ solved</td>` : '<td class="pg-bad">✗ gave up</td>';
      return `<tr><td>${i + 1}. ${e(p.title || '')}</td>${res}<td>${t && t.finished_at ? fmtTime(t.time_ms) : ''}</td><td>${t ? e(t.wrong_moves.join(', ')) : ''}</td><td>${t && t.hints ? t.hints : ''}</td><td>${t ? fmtDate(t.finished_at || t.started_at) : ''}${isLate(a, t) ? ' <span class="tag bad">late</span>' : ''}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }).join('') || '<p class="hint">No homework in this class yet.</p>';
  return h + `<p class="hint">For private coaching, make a separate class for one student: everything you assign there is only theirs.</p>`;
}
function progressGrid(a, pzs, att) {
  const e = X.escHtml;
  const ms = cs.data.members || [];
  if (!ms.length) return '<p class="hint">No students yet.</p>';
  const cell = (sid, pid) => {
    const t = att.find((x) => x.student_id === sid && x.puzzle_id === pid);
    if (!t) return '<td class="pg-none">–</td>';
    if (!t.finished_at) return '<td class="pg-open" title="Opened, not finished">…</td>';
    const tip = `${t.solved ? 'Solved' : 'Not solved'} in ${fmtTime(t.time_ms)}${t.wrong_moves.length ? '; wrong: ' + t.wrong_moves.join(', ') : ''}${t.hints ? '; hints: ' + t.hints : ''}`;
    const late = isLate(a, t) ? '<small class="late">late</small>' : '';
    return `<td class="${t.solved ? (t.wrong_moves.length || t.hints ? 'pg-ok2' : 'pg-ok') : 'pg-bad'}" title="${e(tip)}${late ? '; finished after the due date' : ''}">${t.solved ? '✓' : '✗'} ${fmtTime(t.time_ms)}${t.wrong_moves.length ? `<small>${e(t.wrong_moves.slice(0, 3).join(' '))}</small>` : ''}${late}</td>`;
  };
  return `<div class="scroll"><table class="pgrid"><thead><tr><th>Student</th>${pzs.map((p, i) => `<th title="${e(p.title)}">${i + 1}</th>`).join('')}<th>Total</th></tr></thead><tbody>${ms.map((m) => {
    const mine = att.filter((t) => t.student_id === m.student_id && t.finished_at);
    const tot = mine.reduce((s, t) => s + t.time_ms, 0);
    return `<tr><td>${nameLink(m.student_id, m.profiles && m.profiles.display_name)}</td>${pzs.map((p) => cell(m.student_id, p.id)).join('')}<td>${mine.filter((t) => t.solved).length}/${pzs.length} · ${fmtTime(tot)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
function draftHtml() {
  const e = X.escHtml;
  const d = cs.draft;
  return `<div class="row" style="margin-top:6px"><button class="btn small" type="button" data-a="back">‹ ${e(cs.cur.name)}</button><b>New homework</b></div>
  <form class="cl-form" data-f="assign">
  <label class="fld">Title<input type="text" name="title" required maxlength="120" value="${e(d.title)}"></label>
  <label class="fld">Due (optional)<input type="datetime-local" name="due" value="${e(d.due || '')}"></label>
  <label class="fld">Note for students (optional)<textarea name="note" maxlength="2000" rows="2">${e(d.note || '')}</textarea></label>
  <h3>Puzzles (${d.puzzles.length})</h3>
  <p class="hint">Set up a position on the board and play the solution moves into the move list (your move, the reply, your next move…). Then add it. Students must find every one of your moves.</p>
  <p class="hint">From a book: in the Book tab, tap a diagram. It opens on the board with the book's moves after it (change them if you like), then come back here and add it. This homework stays here while you look.</p>
  <div class="row"><button class="btn small" type="button" data-a="addpos">Add the board position + moves after it</button><button class="btn small" type="button" data-a="addstudy">Add every chapter of this study</button></div>
  <div class="chapters" style="margin-top:8px">${d.puzzles.map((p, i) => `<div class="chap"><span class="i">${i + 1}</span>${e(p.title)}<span class="sub">${Math.ceil(p.solution.length / 2)} move${p.solution.length > 2 ? 's' : ''} to find</span><button class="btn small danger" type="button" data-a="rmpz" data-i="${i}">×</button></div>`).join('')}</div>
  <div class="row" style="margin-top:10px"><button class="btn primary" type="submit" ${d.puzzles.length ? '' : 'disabled'}>Assign to ${e(cs.cur.name)}</button></div></form>`;
}

// ---------- class data ----------
async function openClass(id) {
  cs.cur = cs.classes.find((c) => c.id === id);
  rememberClass(id);
  cs.view = 'class';
  cs.data = {};
  render();
  await loadClass();
}
async function loadClass() {
  const c = cs.cur;
  try {
    const [as, ms, board] = await Promise.all([C.assignments(c.id), C.members(c.id), C.leaderboard(c.id)]);
    const att = await C.attempts(as.map((a) => a.id));
    if (cs.cur !== c) return;
    cs.data = { loaded: true, assignments: as, members: ms, board, attempts: att };
  } catch (e) { note(e.message, true); }
  render();
}

// ---------- puzzles from the board ----------
function puzzleFromNode(node, title) {
  const sol = [];
  for (let n = node; n.children.length && sol.length < 40; n = n.children[0]) sol.push(n.children[0].uci);
  if (!sol.length) return null;
  return { title, fen: node.fen, solution: sol, source: X.st.study ? X.st.study.name : null };
}

// ---------- solving ----------
function solveList(a) {
  return (a.assignment_puzzles || []).sort((x, y) => x.position - y.position).map((ap) => ap.puzzles).filter(Boolean);
}
async function startSolve(a, preview) {
  const list = solveList(a);
  if (!list.length) return;
  const done = new Set((cs.data.attempts || []).filter((t) => t.assignment_id === a.id && t.student_id === cs.profile.id && t.finished_at).map((t) => t.puzzle_id));
  let idx = list.findIndex((p) => !done.has(p.id));
  if (idx < 0) idx = 0;
  cs.solve = { a, list, idx, preview, done };
  document.body.classList.add('solving');
  X.enterSolve();
  await loadPuzzle();
}
async function loadPuzzle() {
  const s = cs.solve;
  const p = s.list[s.idx];
  s.p = p; s.ply = 0; s.wrong = []; s.hints = 0; s.finished = s.done.has(p.id); s.t0 = Date.now(); s.result = null;
  s.fen = p.fen;
  const turn = / b /.test(p.fen) ? 'black' : 'white';
  s.color = turn;
  X.cg.set({ orientation: turn, lastMove: undefined });
  showPos();
  if (!s.preview && !s.finished) { try { await C.startPuzzle(s.a.id, p.id); } catch (e) { note(e.message, true); } }
  bar();
  clearInterval(s.timer);
  s.timer = setInterval(bar, 1000);
}
function showPos(lastMove) {
  const s = cs.solve;
  const pos = X.T.posFromFen(s.fen);
  const mine = pos.turn === s.color && s.ply < s.p.solution.length && !s.result;
  X.cg.set({ fen: s.fen, turnColor: pos.turn, check: pos.isCheck() ? pos.turn : false, lastMove, movable: { color: mine ? pos.turn : undefined, dests: mine ? chessgroundDests(pos) : new Map(), free: false } });
  X.cg.setAutoShapes([]);
  X.cg.setShapes([]);
}
// the side panel while solving: what to do, and every puzzle of the homework
function panel() {
  const s = cs.solve;
  const e = X.escHtml;
  const el = X.$('solvePanel');
  if (!s) { el.innerHTML = ''; return; }
  const status = (p) => (s.done.has(p.id) ? '✓ done' : p === s.p && s.result ? (s.result.solved ? '✓ solved' : '✗') : '');
  el.innerHTML = `<h3>${e(s.a.title)}</h3>
  ${cs.msg && cs.msg.err ? `<p class="msg err">${e(cs.msg.msg)}</p>` : ''}
  <p>Find the best move for <b>${s.color === 'white' ? 'White' : 'Black'}</b>: drag the piece (or tap it, then tap the square). If the puzzle has several moves, the app plays the replies.</p>
  <p class="hint">Wrong moves bounce back and are counted. The clock started when you opened the puzzle.${s.preview ? ' Teacher preview: nothing is recorded.' : ''}</p>
  ${s.a.note ? `<p class="hint">${e(s.a.note)}</p>` : ''}
  <ol>${s.list.map((p, i) => `<li class="${i === s.idx ? 'cur' : ''}"><button type="button" data-s="go" data-i="${i}">${e(p.title || 'Puzzle ' + (i + 1))}</button><span class="st">${status(p)}</span></li>`).join('')}</ol>
  <button class="btn" type="button" data-s="exit">Back to the class</button>`;
}
function bar() {
  const s = cs.solve;
  if (!s) return;
  panel();
  const e = X.escHtml;
  const el = X.$('solveBar');
  const t = s.result ? s.result.time : Date.now() - s.t0;
  const status = s.result ? (s.result.solved ? `<b class="ok">Solved</b> in ${fmtTime(t)}${s.wrong.length ? ` · wrong tries: ${e(s.wrong.join(', '))}` : ''}` : `<b class="bad">Not solved</b> · solution: ${e(s.result.line)}`)
    : s.finished ? 'Already done: practise again (not counted).' : `${s.color === 'white' ? 'White' : 'Black'} to move · ${fmtTime(t)}${s.wrong.length ? ` · ${s.wrong.length} wrong` : ''}`;
  el.hidden = false;
  el.innerHTML = `<div class="row"><b>${e(s.a.title)} · ${s.idx + 1}/${s.list.length}</b>${s.p.title ? `<span class="sub">${e(s.p.title)}</span>` : ''}${s.preview ? '<span class="tag">preview</span>' : ''}</div>
  <p class="solve-status">${status}</p>
  <div class="row">${s.result ? '' : '<button class="btn small" type="button" data-s="hint">Hint</button><button class="btn small" type="button" data-s="giveup">Show solution</button>'}
  ${s.idx > 0 ? '<button class="btn small" type="button" data-s="prev">‹ Previous</button>' : ''}${s.idx < s.list.length - 1 ? '<button class="btn small primary" type="button" data-s="next">Next ›</button>' : ''}<button class="btn small" type="button" data-s="exit">Close</button></div>`;
}
/** Called by main.js for every move on the board while solving. Returns true if handled. */
export function onSolveMove(orig, dest, promo) {
  const s = cs.solve;
  if (!s || s.result) return !!s;
  const want = s.p.solution[s.ply];
  const pos = X.T.posFromFen(s.fen);
  const piece = pos.board.get((orig.charCodeAt(0) - 97) + 8 * (+orig[1] - 1));
  const promotion = promo || (piece && piece.role === 'pawn' && /[18]$/.test(dest) ? 'q' : '');
  const uci = orig + dest + promotion;
  const r = X.T.sanPlayFen(s.fen, sanOf(s.fen, uci));
  // the right move (compared as SAN, so both ways of castling count), or any mate on the last step
  const good = r && (r.san === X.T.sanPlayFen(s.fen, sanOf(s.fen, want))?.san || (r.mate && s.ply === s.p.solution.length - 1));
  if (!good || !r) {
    if (r) s.wrong.push(r.san);
    X.cg.set({ fen: s.fen });
    showPos();
    const sq = dest;
    X.cg.setAutoShapes([{ orig: sq, brush: 'red' }]);
    setTimeout(() => X.cg.setAutoShapes([]), 700);
    bar();
    return true;
  }
  s.fen = r.fen; s.ply++;
  showPos([orig, dest]);
  if (s.ply >= s.p.solution.length) return finish(true), true;
  // the reply
  setTimeout(() => {
    const u = s.p.solution[s.ply];
    const rr = X.T.sanPlayFen(s.fen, sanOf(s.fen, u));
    if (!rr) { finish(true); return; }
    s.fen = rr.fen; s.ply++;
    showPos([u.slice(0, 2), u.slice(2, 4)]);
    if (s.ply >= s.p.solution.length) finish(true);
  }, 450);
  return true;
}
const sanOf = (fen, uci) => X.T.sanOf(fen, uci);
async function finish(solved) {
  const s = cs.solve;
  clearInterval(s.timer);
  const line = [];
  let f = s.p.fen;
  for (const u of s.p.solution) { const san = sanOf(f, u); const r = X.T.sanPlayFen(f, san); if (!r) break; line.push(r.san); f = r.fen; }
  s.result = { solved, time: Date.now() - s.t0, line: line.join(' ') };
  if (!solved) { s.fen = s.p.fen; showPos(); X.cg.setAutoShapes(s.p.solution.slice(0, 1).map((u) => ({ orig: u.slice(0, 2), dest: u.slice(2, 4), brush: 'green' }))); }
  bar();
  if (!s.preview && !s.finished) {
    try { await C.finishPuzzle(s.a.id, s.p.id, solved, s.wrong, s.hints); s.done.add(s.p.id); } catch (e) { note(e.message, true); }
  }
}
function onSolveBar(act, arg) {
  const s = cs.solve;
  if (!s) return;
  if (act === 'hint') { s.hints++; const u = s.p.solution[s.ply]; if (u) X.cg.setAutoShapes([{ orig: u.slice(0, 2), brush: 'blue' }]); bar(); }
  else if (act === 'giveup') finish(false);
  else if (act === 'next' || act === 'prev') { s.idx += act === 'next' ? 1 : -1; loadPuzzle(); }
  else if (act === 'go') { const i = +arg; if (i !== s.idx) { s.idx = i; loadPuzzle(); } }
  else if (act === 'exit') exitSolve();
}
export function exitSolve() {
  const s = cs.solve;
  if (!s) return;
  clearInterval(s.timer);
  cs.solve = null;
  X.$('solveBar').hidden = true;
  document.body.classList.remove('solving');
  panel();
  X.leaveSolve();
  if (cs.cur) loadClass();
}
export const solving = () => !!cs.solve;
export function solveBarClick(e) { const b = e.target.closest('[data-s]'); if (b) onSolveBar(b.dataset.s, b.dataset.i); }

// ---------- events ----------
async function onClick(ev) {
  const b = ev.target.closest('[data-a]');
  if (!b) return;
  const a = b.dataset.a;
  if (cs.msg && cs.msg.err) cs.msg = null;
  try {
    if (a === 'google') await C.signInGoogle();
    else if (a === 'signout') { await C.signOut(); cs.view = 'home'; cs.cur = null; }
    else if (a === 'profile') cs.view = cs.view === 'profile' ? 'home' : 'profile';
    else if (a === 'home') { cs.view = 'home'; cs.cur = null; rememberClass(null); cs.classes = await C.myClasses(); }
    else if (a === 'open') return openClass(b.dataset.id);
    else if (a === 'copylink') { try { await navigator.clipboard.writeText(b.dataset.link); note('Link copied.'); } catch (e) { note('Copy the link from the text above.'); } return; }
    else if (a === 'new') { cs.draft = { title: `Homework ${new Date().toLocaleDateString()}`, puzzles: [] }; cs.view = 'new'; }
    else if (a === 'back') { cs.view = 'class'; }
    else if (a === 'xl') { exportXlsx(b.dataset.what, b.dataset.id); return; }
    else if (a === 'student') { cs.stu = b.dataset.id; cs.view = 'student'; X.$('pane-classes').scrollIntoView({ block: 'start' }); }
    else if (a === 'addpos') {
      saveDraftFields();
      const n = X.st.cur;
      const pz = puzzleFromNode(n, `${X.st.study ? X.st.study.chapters[X.st.chIdx].name : 'Position'}${n.parent ? ' (move ' + n.fen.split(' ')[5] + ')' : ''}`);
      if (!pz) return note('Play the solution moves on the board first: there are no moves after this position.', true);
      cs.draft.puzzles.push(pz);
    } else if (a === 'addstudy') {
      saveDraftFields();
      let added = 0;
      for (const ch of X.st.study.chapters) {
        const tree = X.T.parseGames(ch.pgn)[0];
        const pz = tree && puzzleFromNode(tree.root, ch.name);
        if (pz && cs.draft.puzzles.length < 100) { cs.draft.puzzles.push(pz); added++; }
      }
      note(added ? `Added ${added} chapter${added === 1 ? '' : 's'}.` : 'No chapter in this study has moves to find.', !added);
    } else if (a === 'rmpz') { saveDraftFields(); cs.draft.puzzles.splice(+b.dataset.i, 1); }
    else if (a === 'solve' || a === 'try') { const hw = cs.data.assignments.find((x) => x.id === b.dataset.id); if (hw) startSolve(hw, a === 'try'); return; }
    else if (a === 'delhw') { if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Tap again to delete'; return; } await C.deleteAssignment(b.dataset.id); return loadClass(); }
    else if (a === 'kick') { if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Tap again'; return; } await C.removeMember(cs.cur.id, b.dataset.id); return loadClass(); }
    else if (a === 'leave') { if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Tap again to leave'; return; } await C.removeMember(cs.cur.id, cs.profile.id); cs.view = 'home'; cs.cur = null; cs.classes = await C.myClasses(); }
    else if (a === 'delclass') { if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Tap again: deletes all its homework and results'; return; } await C.deleteClass(cs.cur.id); cs.view = 'home'; cs.cur = null; cs.classes = await C.myClasses(); }
  } catch (e) { note(e.message, true); return; }
  render();
}
function saveDraftFields() {
  const f = X.$('pane-classes').querySelector('form[data-f=assign]');
  if (!f || !cs.draft) return;
  cs.draft.title = f.title.value; cs.draft.due = f.due.value; cs.draft.note = f.note.value;
}
async function onSubmit(ev) {
  const f = ev.target.closest('form[data-f]');
  if (!f) return;
  ev.preventDefault();
  const v = (n) => (f.elements[n] ? f.elements[n].value.trim() : '');
  try {
    switch (f.dataset.f) {
      case 'link': await C.signInLink(v('email')); note('Check your email for the sign-in link.'); return;
      case 'password': {
        const act = ev.submitter && ev.submitter.value;
        if (act === 'up') { const r = await C.signUp(v('email'), f.elements.password.value, v('name')); note(r.session ? 'Account created.' : 'Account created: confirm it from the email we sent, then sign in.'); }
        else await C.signInPassword(v('email'), f.elements.password.value);
        return;
      }
      case 'profile': { const role = f.querySelector('input[name=role]:checked').value; await C.saveProfile({ display_name: v('name'), role }); cs.profile = await C.myProfile(); cs.view = 'home'; break; }
      case 'newclass': { const c = await C.createClass(v('name')); cs.classes = await C.myClasses(); return openClass(c.id); }
      case 'join': { const id = await C.joinClass(v('code')); cs.classes = await C.myClasses(); return openClass(id); }
      case 'assign': {
        saveDraftFields();
        const d = cs.draft;
        await C.createAssignment(cs.cur.id, { title: d.title, note: d.note, due_at: d.due ? new Date(d.due).toISOString() : null, puzzles: d.puzzles });
        cs.draft = null; cs.view = 'class';
        note('Homework assigned.');
        return loadClass();
      }
    }
  } catch (e) { note(e.message, true); return; }
  render();
}
