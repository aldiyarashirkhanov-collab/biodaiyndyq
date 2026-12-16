-- Этап 4: AI-помощник (Gemini через Supabase Edge Function «ai»).
-- Запускать один раз: Supabase → SQL Editor → New query → вставить → Run. Повторный запуск безопасен.
-- Ключ Gemini здесь НЕ нужен: он хранится только в секретах Edge Functions.

-- Сколько новых AI-запросов сделал каждый за день (по времени Алматы). Ответы из кэша не считаются.
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  used int not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
drop policy if exists ai_usage_read on public.ai_usage;
create policy ai_usage_read on public.ai_usage for select to authenticated using (user_id = auth.uid());

-- Общий кэш: объяснение (вопрос + выбранный вариант), подсказка, 5 похожих вопросов.
-- Читает и пишет только функция «ai» (service role) — у учеников доступа нет.
create table if not exists public.ai_cache (
  question_id bigint not null references public.questions(id) on delete cascade,
  kind text not null check (kind in ('explain', 'hint', 'similar')),
  chosen text not null default '',
  body text not null,
  model text,
  created_at timestamptz not null default now(),
  primary key (question_id, kind, chosen)
);
alter table public.ai_cache enable row level security;

-- Совет по ошибкам: один на человека в день (повторное открытие бесплатно)
create table if not exists public.ai_advice (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  body text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.ai_advice enable row level security;
drop policy if exists ai_advice_read on public.ai_advice;
create policy ai_advice_read on public.ai_advice for select to authenticated using (user_id = auth.uid());

-- Списать один запрос из дневного лимита. Возвращает, сколько использовано, или -1, если лимит исчерпан.
create or replace function public.ai_take(p_user uuid, p_limit int)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
  d date := (now() at time zone 'Asia/Almaty')::date;
  v int;
begin
  insert into ai_usage (user_id, day, used) values (p_user, d, 1)
  on conflict (user_id, day) do update set used = ai_usage.used + 1 where ai_usage.used < p_limit
  returning used into v;
  return coalesce(v, -1);
end $$;

-- Вернуть запрос, если Gemini не ответил
create or replace function public.ai_refund(p_user uuid)
returns void
language sql security definer
set search_path = public
as $$
  update ai_usage set used = greatest(used - 1, 0)
  where user_id = p_user and day = (now() at time zone 'Asia/Almaty')::date
$$;

-- Отвечал ли ученик на этот вопрос в сданном тесте (объяснения — только после сдачи).
-- Таблица ответов в разных версиях базы устроена по-разному, поэтому смотрим, какие в ней колонки.
do $$
declare
  has_uid boolean;
  has_att boolean;
begin
  select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'attempt_answers' and column_name = 'user_id') into has_uid;
  select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'attempt_answers' and column_name = 'attempt_id') into has_att;
  if has_uid then
    execute $f$
      create or replace function public.ai_answered(p_user uuid, p_question bigint) returns boolean
      language sql stable security definer set search_path = public as
      $b$ select exists (select 1 from attempt_answers where user_id = p_user and question_id = p_question) $b$ $f$;
  elsif has_att then
    execute $f$
      create or replace function public.ai_answered(p_user uuid, p_question bigint) returns boolean
      language sql stable security definer set search_path = public as
      $b$ select exists (select 1 from attempt_answers aa join attempts a on a.id = aa.attempt_id
                         where a.user_id = p_user and aa.question_id = p_question) $b$ $f$;
  else
    raise exception 'Не нашёл таблицу attempt_answers с колонкой user_id или attempt_id. Пришли скриншот этой ошибки в чат.';
  end if;
end $$;

revoke execute on function public.ai_take(uuid, int) from public, anon, authenticated;
revoke execute on function public.ai_refund(uuid) from public, anon, authenticated;
revoke execute on function public.ai_answered(uuid, bigint) from public, anon, authenticated;
grant execute on function public.ai_take(uuid, int) to service_role;
grant execute on function public.ai_refund(uuid) to service_role;
grant execute on function public.ai_answered(uuid, bigint) to service_role;

-- Права на таблицы: новые проекты Supabase не выдают их сами. Какие строки видны, решают правила RLS выше.
grant select on public.ai_usage, public.ai_cache, public.ai_advice to authenticated;
grant all on public.ai_usage, public.ai_cache, public.ai_advice to service_role;
notify pgrst, 'reload schema';
