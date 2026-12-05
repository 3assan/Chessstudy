-- Fianchetto classroom: teachers, classes, puzzle homework and results.
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste this file > Run.
-- Row level security decides who sees what: a teacher sees their own classes and their students' results;
-- a student sees the classes they joined, their homework and their own results (plus classmates' names
-- and scores on the leaderboard). Solving time is measured by the database, not by the student's device.

-- ---------- tables ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  role text not null default 'student' check (role in ('teacher', 'student')),
  created_at timestamptz not null default now()
);

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  join_code text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 6)),
  created_at timestamptz not null default now()
);

create table if not exists public.class_members (
  class_id uuid not null references public.classes (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (class_id, student_id)
);

-- solution: the moves in UCI (e2e4), starting with the side to move in fen; the student plays
-- moves 1, 3, 5, ... and the app answers with moves 2, 4, ...
create table if not exists public.puzzles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default '' check (char_length(title) <= 120),
  fen text not null check (char_length(fen) <= 100),
  solution text[] not null check (array_length(solution, 1) between 1 and 40),
  source text check (char_length(source) <= 200),
  created_at timestamptz not null default now()
);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  note text check (char_length(note) <= 2000),
  due_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.assignment_puzzles (
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  puzzle_id uuid not null references public.puzzles (id) on delete cascade,
  position int not null default 0,
  primary key (assignment_id, puzzle_id)
);

create table if not exists public.attempts (
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  puzzle_id uuid not null references public.puzzles (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  solved boolean not null default false,
  wrong_moves text[] not null default '{}',
  hints int not null default 0,
  time_ms int not null default 0,
  primary key (assignment_id, puzzle_id, student_id)
);

create index if not exists class_members_student on public.class_members (student_id);
create index if not exists assignments_class on public.assignments (class_id);
create index if not exists attempts_student on public.attempts (student_id);

-- ---------- helpers (security definer, so policies do not recurse) ----------
create or replace function public.is_class_teacher(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from classes where id = cid and teacher_id = auth.uid());
$$;

create or replace function public.is_class_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from class_members where class_id = cid and student_id = auth.uid());
$$;

create or replace function public.shares_class(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from classes c
    left join class_members m on m.class_id = c.id
    where (c.teacher_id = auth.uid() and m.student_id = other)
       or (c.teacher_id = other and m.student_id = auth.uid())
       or (m.student_id = other and exists (select 1 from class_members m2 where m2.class_id = c.id and m2.student_id = auth.uid()))
  );
$$;

create or replace function public.assignment_class(aid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select class_id from assignments where id = aid;
$$;

create or replace function public.can_see_puzzle(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from puzzles where id = pid and owner_id = auth.uid())
      or exists (
        select 1 from assignment_puzzles ap join assignments a on a.id = ap.assignment_id
        where ap.puzzle_id = pid and (is_class_teacher(a.class_id) or is_class_member(a.class_id))
      );
$$;

-- a profile row for every new account (name from sign-up data or the email)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1), ''), 60))
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.class_members enable row level security;
alter table public.puzzles enable row level security;
alter table public.assignments enable row level security;
alter table public.assignment_puzzles enable row level security;
alter table public.attempts enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (id = auth.uid() or shares_class(id));
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert with check (id = auth.uid());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists classes_read on public.classes;
create policy classes_read on public.classes for select using (teacher_id = auth.uid() or is_class_member(id));
drop policy if exists classes_write on public.classes;
create policy classes_write on public.classes for insert with check (
  teacher_id = auth.uid() and exists (select 1 from profiles where id = auth.uid() and role = 'teacher'));
drop policy if exists classes_update on public.classes;
create policy classes_update on public.classes for update using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());
drop policy if exists classes_delete on public.classes;
create policy classes_delete on public.classes for delete using (teacher_id = auth.uid());

-- students join with join_class(code); teachers can remove students; students can leave
drop policy if exists members_read on public.class_members;
create policy members_read on public.class_members for select using (is_class_teacher(class_id) or is_class_member(class_id));
drop policy if exists members_delete on public.class_members;
create policy members_delete on public.class_members for delete using (is_class_teacher(class_id) or student_id = auth.uid());

drop policy if exists puzzles_read on public.puzzles;
create policy puzzles_read on public.puzzles for select using (owner_id = auth.uid() or can_see_puzzle(id));
drop policy if exists puzzles_insert on public.puzzles;
create policy puzzles_insert on public.puzzles for insert with check (owner_id = auth.uid());
drop policy if exists puzzles_update on public.puzzles;
create policy puzzles_update on public.puzzles for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists puzzles_delete on public.puzzles;
create policy puzzles_delete on public.puzzles for delete using (owner_id = auth.uid());

drop policy if exists assignments_read on public.assignments;
create policy assignments_read on public.assignments for select using (is_class_teacher(class_id) or is_class_member(class_id));
drop policy if exists assignments_insert on public.assignments;
create policy assignments_insert on public.assignments for insert with check (is_class_teacher(class_id));
drop policy if exists assignments_update on public.assignments;
create policy assignments_update on public.assignments for update using (is_class_teacher(class_id)) with check (is_class_teacher(class_id));
drop policy if exists assignments_delete on public.assignments;
create policy assignments_delete on public.assignments for delete using (is_class_teacher(class_id));

drop policy if exists ap_read on public.assignment_puzzles;
create policy ap_read on public.assignment_puzzles for select using (
  is_class_teacher(assignment_class(assignment_id)) or is_class_member(assignment_class(assignment_id)));
drop policy if exists ap_insert on public.assignment_puzzles;
create policy ap_insert on public.assignment_puzzles for insert with check (
  is_class_teacher(assignment_class(assignment_id)) and exists (select 1 from puzzles where id = puzzle_id and owner_id = auth.uid()));
drop policy if exists ap_delete on public.assignment_puzzles;
create policy ap_delete on public.assignment_puzzles for delete using (is_class_teacher(assignment_class(assignment_id)));

-- results are written only through start_puzzle / finish_puzzle below
drop policy if exists attempts_read on public.attempts;
create policy attempts_read on public.attempts for select using (
  student_id = auth.uid() or is_class_teacher(assignment_class(assignment_id)));

-- ---------- actions ----------
create or replace function public.join_class(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select id into cid from classes where join_code = upper(trim(code));
  if cid is null then raise exception 'no class with this code'; end if;
  insert into class_members (class_id, student_id) values (cid, auth.uid()) on conflict do nothing;
  return cid;
end;
$$;

-- the clock starts when the student first opens the puzzle
create or replace function public.start_puzzle(aid uuid, pid uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare t timestamptz;
begin
  if not is_class_member(assignment_class(aid)) then raise exception 'not in this class'; end if;
  if not exists (select 1 from assignment_puzzles where assignment_id = aid and puzzle_id = pid) then raise exception 'not in this homework'; end if;
  insert into attempts (assignment_id, puzzle_id, student_id) values (aid, pid, auth.uid()) on conflict do nothing;
  select started_at into t from attempts where assignment_id = aid and puzzle_id = pid and student_id = auth.uid();
  return t;
end;
$$;

-- only the first finish counts; time is measured here from start_puzzle
create or replace function public.finish_puzzle(aid uuid, pid uuid, is_solved boolean, wrong text[], hint_count int) returns void
language plpgsql security definer set search_path = public as $$
begin
  update attempts set
    finished_at = now(),
    solved = is_solved,
    wrong_moves = coalesce(wrong[1:50], '{}'),
    hints = greatest(0, least(coalesce(hint_count, 0), 99)),
    time_ms = least(extract(epoch from (now() - started_at)) * 1000, 2147483647)::int
  where assignment_id = aid and puzzle_id = pid and student_id = auth.uid() and finished_at is null;
end;
$$;

-- points: 3 solved first time, 2 solved after mistakes, 1 solved with a hint; streak = days in a row with a solve
create or replace function public.class_leaderboard(cid uuid)
returns table (student_id uuid, display_name text, solved int, first_try int, points int, week_points int, streak int)
language sql stable security definer set search_path = public as $$
  with allowed as (select is_class_teacher(cid) or is_class_member(cid) as ok),
  scored as (
    select t.student_id, t.finished_at,
      case when not t.solved then 0 when t.hints > 0 then 1 when cardinality(t.wrong_moves) > 0 then 2 else 3 end as pts,
      t.solved, (t.solved and t.hints = 0 and cardinality(t.wrong_moves) = 0) as clean
    from attempts t join assignments a on a.id = t.assignment_id
    where a.class_id = cid and t.finished_at is not null
  ),
  days as (
    select distinct s.student_id, (s.finished_at at time zone 'utc')::date as d from scored s where s.solved
  ),
  runs as (
    select student_id, d, d - (row_number() over (partition by student_id order by d))::int as grp from days
  ),
  streaks as (
    select student_id, count(*)::int as len, max(d) as last_day from runs group by student_id, grp
  ),
  current_streak as (
    select student_id, max(len) filter (where last_day >= (now() at time zone 'utc')::date - 1) as streak from streaks group by student_id
  )
  select m.student_id, p.display_name,
    coalesce(count(*) filter (where s.solved), 0)::int,
    coalesce(count(*) filter (where s.clean), 0)::int,
    coalesce(sum(s.pts), 0)::int,
    coalesce(sum(s.pts) filter (where s.finished_at > now() - interval '7 days'), 0)::int,
    coalesce(max(cs.streak), 0)::int
  from class_members m
  join profiles p on p.id = m.student_id
  left join scored s on s.student_id = m.student_id
  left join current_streak cs on cs.student_id = m.student_id
  where m.class_id = cid and (select ok from allowed)
  group by m.student_id, p.display_name
  order by 5 desc, 2;
$$;

grant execute on function public.join_class(text), public.start_puzzle(uuid, uuid), public.finish_puzzle(uuid, uuid, boolean, text[], int), public.class_leaderboard(uuid) to authenticated;
revoke execute on function public.join_class(text), public.start_puzzle(uuid, uuid), public.finish_puzzle(uuid, uuid, boolean, text[], int), public.class_leaderboard(uuid) from public, anon;
