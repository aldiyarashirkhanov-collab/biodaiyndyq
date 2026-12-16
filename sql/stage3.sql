-- Этап 3: таймер учёбы (как YPT).
-- Запускать один раз: Supabase → SQL Editor → New query → вставить → Run. Повторный запуск безопасен.
-- День и неделя считаются по времени Казахстана (Asia/Almaty).

-- Предметы: у каждого свой список
create table if not exists public.study_subjects (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  color text not null default '#0b8462' check (color ~ '^#[0-9a-fA-F]{6}$'),
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists study_subjects_user_idx on public.study_subjects (user_id);
alter table public.study_subjects enable row level security;
drop policy if exists study_subjects_own on public.study_subjects;
create policy study_subjects_own on public.study_subjects for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Сессии: пишутся только через finish_study (там проверки), читать и удалять можно свои
create table if not exists public.study_sessions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id bigint references public.study_subjects(id) on delete set null,
  subject_name text,
  mode text not null default 'stopwatch' check (mode in ('stopwatch', 'pomodoro')),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  seconds int not null check (seconds between 60 and 21600),
  created_at timestamptz not null default now(),
  check (ended_at > started_at)
);
create index if not exists study_sessions_user_idx on public.study_sessions (user_id, started_at);
create index if not exists study_sessions_started_idx on public.study_sessions (started_at);
alter table public.study_sessions enable row level security;
drop policy if exists study_sessions_read on public.study_sessions;
create policy study_sessions_read on public.study_sessions for select to authenticated using (user_id = auth.uid());
drop policy if exists study_sessions_del on public.study_sessions;
create policy study_sessions_del on public.study_sessions for delete to authenticated using (user_id = auth.uid());

-- Личные настройки: цель на день
create table if not exists public.study_prefs (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  daily_goal_min int not null default 120 check (daily_goal_min between 10 and 960),
  updated_at timestamptz not null default now()
);
alter table public.study_prefs enable row level security;
drop policy if exists study_prefs_own on public.study_prefs;
create policy study_prefs_own on public.study_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Кто сейчас занимается: своя строка, пока таймер идёт. Чужие видны только через study_now()
create table if not exists public.study_live (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  subject_name text check (char_length(subject_name) <= 40),
  started_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.study_live enable row level security;
drop policy if exists study_live_own on public.study_live;
create policy study_live_own on public.study_live for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Сохранение сессии с проверками: не больше 6 часов, время не больше реального промежутка,
-- не в будущем, не старше 30 часов, без наложения на свои же сессии. Повторная отправка той же сессии безопасна.
create or replace function public.finish_study(p_subject bigint, p_started timestamptz, p_ended timestamptz, p_seconds int, p_mode text)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_name text;
  v_id bigint;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_mode not in ('stopwatch', 'pomodoro') then raise exception 'bad mode'; end if;
  if p_started is null or p_ended is null or p_ended <= p_started then raise exception 'bad time'; end if;
  if p_ended > now() + interval '2 minutes' or p_started < now() - interval '30 hours' then raise exception 'bad time'; end if;
  if p_seconds < 60 then raise exception 'too short'; end if;
  if p_seconds > 21600 or p_seconds > extract(epoch from (p_ended - p_started)) + 60 then raise exception 'too long'; end if;

  select id into v_id from study_sessions where user_id = uid and started_at = p_started;
  if v_id is not null then return v_id; end if; -- уже сохранено

  if exists (select 1 from study_sessions where user_id = uid and started_at < p_ended and ended_at > p_started) then
    raise exception 'overlap';
  end if;

  if p_subject is not null then
    select name into v_name from study_subjects where id = p_subject and user_id = uid;
    if v_name is null then p_subject := null; end if;
  end if;

  insert into study_sessions (user_id, subject_id, subject_name, mode, started_at, ended_at, seconds)
  values (uid, p_subject, v_name, p_mode, p_started, p_ended, p_seconds)
  returning id into v_id;
  delete from study_live where user_id = uid;
  return v_id;
end $$;

-- Кто сейчас занимается (таймер запущен и отзывался последние 2 часа 10 минут)
create or replace function public.study_now()
returns table (user_id uuid, display_name text, subject_name text, started_at timestamptz)
language sql stable security definer
set search_path = public
as $$
  select l.user_id, coalesce(p.display_name, p.username), l.subject_name, l.started_at
  from study_live l join profiles p on p.id = l.user_id
  where auth.uid() is not null
    and l.started_at > now() - interval '6 hours'
    and l.updated_at > now() - interval '2 hours 10 minutes'
  order by l.started_at
$$;

-- Рейтинг часов: day | week | month (по времени Алматы)
create or replace function public.study_leaderboard(p_period text default 'day')
returns table (user_id uuid, display_name text, seconds bigint)
language sql stable security definer
set search_path = public
as $$
  with b as (
    select (date_trunc(case when p_period in ('week', 'month') then p_period else 'day' end,
                       now() at time zone 'Asia/Almaty') at time zone 'Asia/Almaty') as since
  )
  select s.user_id, coalesce(p.display_name, p.username), sum(s.seconds)::bigint
  from study_sessions s join profiles p on p.id = s.user_id, b
  where auth.uid() is not null and s.started_at >= b.since
  group by s.user_id, p.display_name, p.username
  order by 3 desc
  limit 100
$$;

revoke execute on function public.finish_study(bigint, timestamptz, timestamptz, int, text) from public, anon;
revoke execute on function public.study_now() from public, anon;
revoke execute on function public.study_leaderboard(text) from public, anon;
grant execute on function public.finish_study(bigint, timestamptz, timestamptz, int, text) to authenticated;
grant execute on function public.study_now() to authenticated;
grant execute on function public.study_leaderboard(text) to authenticated;

-- Права на таблицы: новые проекты Supabase не выдают их сами. Какие строки видны, решают правила RLS выше.
grant select, insert, update, delete on public.study_subjects, public.study_sessions, public.study_prefs, public.study_live to authenticated;
grant all on public.study_subjects, public.study_sessions, public.study_prefs, public.study_live to service_role;
notify pgrst, 'reload schema';
