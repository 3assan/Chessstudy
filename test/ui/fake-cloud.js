// Stand-in for src/cloud.js in UI tests: same functions, data in localStorage, same rules as the SQL (simplified).
const K = 'fake-cloud';
const load = () => JSON.parse(localStorage.getItem(K) || '{"users":{},"profiles":{},"classes":[],"members":[],"puzzles":[],"assignments":[],"ap":[],"attempts":[],"me":null}');
const save = (d) => localStorage.setItem(K, JSON.stringify(d));
const uid = () => Math.random().toString(36).slice(2, 10);
let listeners = [];
export const configured = () => true;
export async function session() { const d = load(); return d.me ? { user: { id: d.me, email: d.users[d.me] } } : null; }
export async function onAuth(cb) { listeners.push(cb); }
const fire = async () => { const s = await session(); listeners.forEach((f) => f(s)); };
export async function signInLink() {}
export async function signInGoogle() {}
export async function signUp(email, pw, name) { const d = load(); const id = uid(); d.users[id] = email; d.profiles[id] = { id, display_name: name || email.split('@')[0], role: 'student' }; d.me = id; save(d); await fire(); return { session: {} }; }
export async function signInPassword(email) { const d = load(); const id = Object.keys(d.users).find((k) => d.users[k] === email); if (!id) throw new Error('Invalid login credentials'); d.me = id; save(d); await fire(); }
export async function signOut() { const d = load(); d.me = null; save(d); await fire(); }
export async function myProfile() { const d = load(); return d.profiles[d.me]; }
export async function saveProfile(p) { const d = load(); Object.assign(d.profiles[d.me], { display_name: p.display_name, role: p.role }); save(d); }
const mine = (d) => d.classes.filter((c) => c.teacher_id === d.me || d.members.some((m) => m.class_id === c.id && m.student_id === d.me));
export async function myClasses() { return mine(load()); }
export async function createClass(name) { const d = load(); if (d.profiles[d.me].role !== 'teacher') throw new Error('new row violates row-level security policy for table "classes"'); const c = { id: uid(), teacher_id: d.me, name, join_code: uid().slice(0, 6).toUpperCase(), created_at: new Date().toISOString() }; d.classes.push(c); save(d); return c; }
export async function deleteClass(id) { const d = load(); d.classes = d.classes.filter((c) => c.id !== id); save(d); }
export async function joinClass(code) { const d = load(); const c = d.classes.find((x) => x.join_code === code.trim().toUpperCase()); if (!c) throw new Error('no class with this code'); if (!d.members.some((m) => m.class_id === c.id && m.student_id === d.me)) d.members.push({ class_id: c.id, student_id: d.me, joined_at: new Date().toISOString() }); save(d); return c.id; }
export async function members(cid) { const d = load(); return d.members.filter((m) => m.class_id === cid).map((m) => ({ ...m, profiles: { display_name: d.profiles[m.student_id].display_name } })); }
export async function removeMember(cid, sid) { const d = load(); d.members = d.members.filter((m) => !(m.class_id === cid && m.student_id === sid)); save(d); }
export async function assignments(cid) { const d = load(); return d.assignments.filter((a) => a.class_id === cid).map((a) => ({ ...a, assignment_puzzles: d.ap.filter((x) => x.assignment_id === a.id).map((x) => ({ position: x.position, puzzles: d.puzzles.find((p) => p.id === x.puzzle_id) })) })); }
export async function createAssignment(cid, { title, note, due_at, puzzles }) { const d = load(); const a = { id: uid(), class_id: cid, title, note, due_at, created_at: new Date().toISOString() }; d.assignments.push(a); puzzles.forEach((p, i) => { const pz = { ...p, id: uid(), owner_id: d.me }; d.puzzles.push(pz); d.ap.push({ assignment_id: a.id, puzzle_id: pz.id, position: i }); }); save(d); return a; }
export async function deleteAssignment(id) { const d = load(); d.assignments = d.assignments.filter((a) => a.id !== id); save(d); }
export async function attempts(ids) { const d = load(); const teacherOf = (aid) => { const a = d.assignments.find((x) => x.id === aid); return a && d.classes.find((c) => c.id === a.class_id).teacher_id === d.me; }; return d.attempts.filter((t) => ids.includes(t.assignment_id) && (t.student_id === d.me || teacherOf(t.assignment_id))); }
export async function startPuzzle(aid, pid) { const d = load(); if (!d.attempts.some((t) => t.assignment_id === aid && t.puzzle_id === pid && t.student_id === d.me)) d.attempts.push({ assignment_id: aid, puzzle_id: pid, student_id: d.me, started_at: Date.now(), finished_at: null, solved: false, wrong_moves: [], hints: 0, time_ms: 0 }); save(d); }
export async function finishPuzzle(aid, pid, solved, wrong, hints) { const d = load(); const t = d.attempts.find((x) => x.assignment_id === aid && x.puzzle_id === pid && x.student_id === d.me); if (t && !t.finished_at) Object.assign(t, { finished_at: new Date().toISOString(), solved, wrong_moves: wrong, hints, time_ms: Date.now() - t.started_at }); save(d); }
export async function leaderboard(cid) { const d = load(); const aids = d.assignments.filter((a) => a.class_id === cid).map((a) => a.id); return d.members.filter((m) => m.class_id === cid).map((m) => { const ts = d.attempts.filter((t) => aids.includes(t.assignment_id) && t.student_id === m.student_id && t.finished_at); const pts = ts.reduce((s, t) => s + (!t.solved ? 0 : t.hints ? 1 : t.wrong_moves.length ? 2 : 3), 0); return { student_id: m.student_id, display_name: d.profiles[m.student_id].display_name, solved: ts.filter((t) => t.solved).length, first_try: 0, points: pts, week_points: pts, streak: ts.some((t) => t.solved) ? 1 : 0 }; }).sort((a, b) => b.points - a.points); }
