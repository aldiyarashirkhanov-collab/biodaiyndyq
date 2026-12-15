-- Этап 2: уровни сложности и поиск по вопросам.
-- Запускать один раз: Supabase → SQL Editor → New query → вставить → Run. Повторный запуск безопасен.

-- Уровень вопроса: 1 — лёгкий, 2 — средний, 3 — сложный.
-- level берётся из строк «Навык / Skill / Bloom's Taxonomy» в docx тестбанка;
-- level_ai позже заполнит AI для вопросов, где такой строки нет.
alter table public.questions add column if not exists level smallint;
alter table public.questions add column if not exists level_ai smallint;
do $$ begin
  alter table public.questions add constraint questions_level_chk check (level between 1 and 3);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.questions add constraint questions_level_ai_chk check (level_ai between 1 and 3);
exception when duplicate_object then null; end $$;
create index if not exists questions_chapter_level_idx on public.questions (chapter_id, level);

-- Поиск по тексту вопроса, вариантам и теме (без HTML-тегов). Только главы, без олимпиадных туров.
-- security invoker: работают обычные правила доступа к таблице questions; ответы тут не отдаются.
create or replace function public.search_questions(p_q text, p_limit int default 60)
returns setof public.questions
language sql stable security invoker
set search_path = public
as $$
  with t as (
    select '%' || replace(replace(replace(trim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat
  )
  select q.* from public.questions q, t
  where length(trim(p_q)) >= 2 and q.chapter_id < 1000
    and (regexp_replace(q.body, '<[^>]+>', ' ', 'g') ilike t.pat
      or regexp_replace(q.options::text, '<[^>]+>', ' ', 'g') ilike t.pat
      or coalesce(q.topic, '') ilike t.pat)
  order by q.chapter_id, q.num
  limit least(greatest(coalesce(p_limit, 60), 1), 200)
$$;
revoke execute on function public.search_questions(text, int) from public, anon;
grant execute on function public.search_questions(text, int) to authenticated;
