// Classroom data: sign-in, classes, homework and results, on Supabase (loaded only when used).
// Every call goes through the database's row-level security; nothing here is trusted on its own.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const configured = () => !!(SUPABASE_URL && SUPABASE_KEY);
let sbp = null;
export function sb() {
  if (!sbp) {
    sbp = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } }));
  }
  return sbp;
}
const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const here = () => location.origin + location.pathname;

// ---------- sign-in ----------
export async function session() { return ok(await (await sb()).auth.getSession()).session; }
export async function onAuth(cb) { (await sb()).auth.onAuthStateChange((_e, s) => cb(s)); }
export async function signInLink(email) { ok(await (await sb()).auth.signInWithOtp({ email, options: { emailRedirectTo: here() } })); }
export async function signInPassword(email, password) { ok(await (await sb()).auth.signInWithPassword({ email, password })); }
export async function signUp(email, password, name) {
  return ok(await (await sb()).auth.signUp({ email, password, options: { emailRedirectTo: here(), data: { full_name: name } } }));
}
export async function signInGoogle() { ok(await (await sb()).auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here() } })); }
export async function signOut() { ok(await (await sb()).auth.signOut()); }

// ---------- profile ----------
export async function myProfile() {
  const s = await session();
  if (!s) return null;
  const rows = ok(await (await sb()).from('profiles').select('*').eq('id', s.user.id));
  return rows[0] || { id: s.user.id, display_name: '', role: 'student' };
}
export async function saveProfile(p) {
  const s = await session();
  ok(await (await sb()).from('profiles').upsert({ id: s.user.id, display_name: p.display_name, role: p.role }));
}

// ---------- classes ----------
export async function myClasses() { return ok(await (await sb()).from('classes').select('*').order('created_at')); }
export async function createClass(name) {
  const s = await session();
  return ok(await (await sb()).from('classes').insert({ teacher_id: s.user.id, name }).select().single());
}
export async function deleteClass(id) { ok(await (await sb()).from('classes').delete().eq('id', id)); }
export async function joinClass(code) { return ok(await (await sb()).rpc('join_class', { code })); }
export async function members(classId) {
  return ok(await (await sb()).from('class_members').select('student_id, joined_at, profiles(display_name)').eq('class_id', classId).order('joined_at'));
}
export async function removeMember(classId, studentId) { ok(await (await sb()).from('class_members').delete().eq('class_id', classId).eq('student_id', studentId)); }
export async function leaderboard(classId) { return ok(await (await sb()).rpc('class_leaderboard', { cid: classId })); }

// ---------- homework ----------
export async function assignments(classId) {
  return ok(await (await sb()).from('assignments').select('*, assignment_puzzles(position, puzzles(*))').eq('class_id', classId).order('created_at', { ascending: false }));
}
/** puzzles: [{ title, fen, solution: [uci...], source }] */
export async function createAssignment(classId, { title, note, due_at, puzzles }) {
  const c = await sb();
  const s = await session();
  const made = ok(await c.from('puzzles').insert(puzzles.map((p) => ({ title: p.title, fen: p.fen, solution: p.solution, source: p.source || null, owner_id: s.user.id }))).select('id'));
  let a = null;
  try {
    a = ok(await c.from('assignments').insert({ class_id: classId, title, note: note || null, due_at: due_at || null }).select().single());
    ok(await c.from('assignment_puzzles').insert(made.map((p, i) => ({ assignment_id: a.id, puzzle_id: p.id, position: i }))));
    return a;
  } catch (e) {
    // undo the half-made homework so students never see an empty one
    if (a) await c.from('assignments').delete().eq('id', a.id);
    await c.from('puzzles').delete().in('id', made.map((p) => p.id));
    throw new Error('Could not assign the homework: ' + e.message);
  }
}
export async function deleteAssignment(id) { ok(await (await sb()).from('assignments').delete().eq('id', id)); }
export async function attempts(assignmentIds) {
  if (!assignmentIds.length) return [];
  return ok(await (await sb()).from('attempts').select('*').in('assignment_id', assignmentIds));
}
export async function startPuzzle(aid, pid) { return ok(await (await sb()).rpc('start_puzzle', { aid, pid })); }
export async function finishPuzzle(aid, pid, solved, wrong, hints) {
  ok(await (await sb()).rpc('finish_puzzle', { aid, pid, is_solved: solved, wrong, hint_count: hints }));
}
