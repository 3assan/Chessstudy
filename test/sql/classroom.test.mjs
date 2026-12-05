// Tests the classroom database rules in an in-memory Postgres (PGlite) with a stand-in for Supabase auth.
// Run: node test/sql/classroom.test.mjs (or npm test)
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert';

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant execute on function auth.uid() to authenticated, anon;
`);
await db.exec(readFileSync(new URL('../../supabase/migrations/0001_classroom.sql', import.meta.url), 'utf8'));
await db.exec(`grant usage on schema public to authenticated, anon;
  grant select, insert, update, delete on all tables in schema public to authenticated;`);

const T = '11111111-1111-1111-1111-111111111111', S1 = '22222222-2222-2222-2222-222222222222', S2 = '33333333-3333-3333-3333-333333333333', X = '44444444-4444-4444-4444-444444444444';
for (const [id, email, name] of [[T, 'coach@x.com', 'Coach'], [S1, 'amy@x.com', 'Amy'], [S2, 'bob@x.com', 'Bob'], [X, 'eve@x.com', 'Eve']])
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [id, email, JSON.stringify({ full_name: name })]);
assert.equal((await db.query('select count(*)::int n from public.profiles')).rows[0].n, 4, 'profiles made on sign-up');

async function as(user, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user}', false); set role authenticated;`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role'); }
}
const fails = async (user, sql, params, why) => { await assert.rejects(() => as(user, sql, params), undefined, why); };

// a student cannot create a class; a teacher can
await fails(S1, `insert into classes (teacher_id, name) values ($1, 'Mine')`, [S1], 'student cannot create a class');
await as(T, `update profiles set role = 'teacher' where id = $1`, [T]);
const [cls] = await as(T, `insert into classes (teacher_id, name) values ($1, 'Juniors') returning id, join_code`, [T]);
assert.match(cls.join_code, /^[0-9A-F]{6}$/);

// students join with the code; outsiders see nothing
await as(S1, `select join_class($1)`, [cls.join_code.toLowerCase()]);
await as(S2, `select join_class($1)`, [cls.join_code]);
assert.equal((await as(X, `select * from classes`)).length, 0, 'outsider sees no class');
assert.equal((await as(S1, `select * from classes`)).length, 1, 'member sees the class');
await fails(X, `insert into class_members (class_id, student_id) values ($1, $2)`, [cls.id, X], 'no joining without the code function');

// teacher makes a puzzle and homework
const [pz] = await as(T, `insert into puzzles (owner_id, title, fen, solution) values ($1, 'Mate in 2', '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 16', '{b3b8,d7b8,d1d8}') returning id`, [T]);
const [hw] = await as(T, `insert into assignments (class_id, title) values ($1, 'Week 1') returning id`, [cls.id]);
await as(T, `insert into assignment_puzzles (assignment_id, puzzle_id) values ($1, $2)`, [hw.id, pz.id]);
await fails(S1, `insert into assignments (class_id, title) values ($1, 'Hack')`, [cls.id], 'student cannot set homework');
assert.equal((await as(S1, `select * from puzzles`)).length, 1, 'student sees the homework puzzle');
assert.equal((await as(X, `select * from puzzles`)).length, 0, 'outsider sees no puzzle');

// solving: start, then finish; time measured by the database; second finish ignored; no direct writes
await as(S1, `select start_puzzle($1, $2)`, [hw.id, pz.id]);
await as(S1, `update attempts set solved = true, time_ms = 1 where student_id = $1`, [S1]); // silently changes nothing
assert.equal((await as(S1, `select solved from attempts`))[0].solved, false, 'no direct edits of results');
await as(S1, `select finish_puzzle($1, $2, true, '{Qb7}', 0)`, [hw.id, pz.id]);
await as(S1, `select finish_puzzle($1, $2, true, '{}', 0)`, [hw.id, pz.id]);
const a1 = await as(S1, `select * from attempts`);
assert.equal(a1.length, 1); assert.equal(a1[0].solved, true); assert.deepEqual(a1[0].wrong_moves, ['Qb7']);
await as(S2, `select start_puzzle($1, $2)`, [hw.id, pz.id]);
await as(S2, `select finish_puzzle($1, $2, true, '{}', 0)`, [hw.id, pz.id]);
assert.equal((await as(S1, `select * from attempts`)).length, 1, 'a student sees only their own results');
assert.equal((await as(T, `select * from attempts`)).length, 2, 'the teacher sees all results');
await fails(X, `select start_puzzle($1, $2)`, [hw.id, pz.id], 'outsider cannot start');

// leaderboard: Bob solved cleanly (3), Amy after a mistake (2); classmates' names visible to members
const lb = await as(S1, `select * from class_leaderboard($1)`, [cls.id]);
assert.deepEqual(lb.map((r) => [r.display_name, r.points, r.first_try, r.streak]), [['Bob', 3, 1, 1], ['Amy', 2, 0, 1]]);
assert.equal((await as(X, `select * from class_leaderboard($1)`, [cls.id])).length, 0, 'outsider gets no leaderboard');
assert.equal((await as(S1, `select * from profiles`)).length, 3, 'Amy sees herself, Bob and the coach');
assert.equal((await as(X, `select * from profiles`)).length, 1, 'outsider sees only themself');

// teacher removes a student; student leaves
await as(T, `delete from class_members where student_id = $1`, [S2]);
assert.equal((await as(S2, `select * from classes`)).length, 0);
console.log('classroom SQL tests passed');
