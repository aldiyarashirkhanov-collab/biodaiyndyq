-- Банк задач: задачи с тегами тем, проверка ответа на сервере, интервальное повторение по темам.
-- Применено через Supabase MCP. Повторный запуск безопасен.
-- Ответы и решения лежат в task_keys: ученику их отдаёт только task_answer() после ответа.

create table if not exists public.task_topics (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  title text not null check (char_length(title) between 2 and 80),
  section text not null default 'Другое',
  ord int not null default 1000
);

alter table public.task_topics add column if not exists books text; -- что почитать по теме

create table if not exists public.tasks (
  id bigint generated always as identity primary key,
  ext_id text not null unique,                 -- постоянный код: повторный импорт обновляет, а не дублирует
  kind text not null check (kind in ('choice', 'multi', 'number')),
  body text not null,
  options jsonb not null default '[]',         -- [{"l":"A","h":"текст"}]
  unit text,
  level int not null default 2 check (level between 1 and 3),
  topics text[] not null check (cardinality(topics) > 0),
  source text,
  published boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists tasks_topics_idx on public.tasks using gin (topics);

create table if not exists public.task_keys (
  task_id bigint primary key references public.tasks(id) on delete cascade,
  answer text not null,                        -- буква, буквы подряд (ACD) или число с точкой
  tol numeric not null default 0 check (tol >= 0), -- допуск для числа
  solution text
);

create table if not exists public.task_reviews (
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_id bigint not null references public.tasks(id) on delete cascade,
  stage int not null default 0,                -- верных повторений подряд
  tries int not null default 0,
  correct int not null default 0,
  last_ok boolean not null,
  due timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, task_id)
);
create index if not exists task_reviews_task_idx on public.task_reviews (task_id);

alter table public.task_topics enable row level security;
alter table public.tasks enable row level security;
alter table public.task_keys enable row level security;
alter table public.task_reviews enable row level security;

drop policy if exists task_topics_read on public.task_topics;
create policy task_topics_read on public.task_topics for select to authenticated using (true);
drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks for select to authenticated using (published or public.tb_is_admin());
drop policy if exists tasks_admin_upd on public.tasks;
create policy tasks_admin_upd on public.tasks for update to authenticated
  using (public.tb_is_admin()) with check (public.tb_is_admin());
drop policy if exists task_keys_admin on public.task_keys;
create policy task_keys_admin on public.task_keys for select to authenticated using (public.tb_is_admin());
drop policy if exists task_reviews_own on public.task_reviews;
create policy task_reviews_own on public.task_reviews for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.task_topics, public.tasks, public.task_keys, public.task_reviews from anon, authenticated;
grant select on public.task_topics, public.tasks, public.task_keys, public.task_reviews to authenticated;
grant update (published) on public.tasks to authenticated;
grant all on public.task_topics, public.tasks, public.task_keys, public.task_reviews to service_role;

-- Проверить ответ и назначить повторение. Пустой ответ = «не знаю».
-- Верно: 1 → 3 → 7 → 16 → 35 → 90 дней. Ошибка: завтра и сначала.
-- Верный ответ раньше срока интервал не увеличивает.
create or replace function public.task_answer(p_task bigint, p_answer text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  t tasks; k task_keys; r task_reviews;
  a text := btrim(coalesce(p_answer, ''));
  ok boolean := false;
  st int; d timestamptz;
  steps int[] := array[1, 3, 7, 16, 35, 90];
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into t from tasks where id = p_task and (published or tb_is_admin());
  if not found then raise exception 'Задача не найдена'; end if;
  select * into k from task_keys where task_id = p_task;
  if not found then raise exception 'У задачи нет ответа'; end if;

  if t.kind = 'number' then
    a := replace(replace(replace(a, ' ', ''), ',', '.'), '−', '-');
    if a ~ '^[+-]?[0-9]{1,15}(\.[0-9]{1,15})?$' then ok := abs(a::numeric - k.answer::numeric) <= k.tol;
    elsif a <> '' then raise exception 'Введи число'; end if;
  elsif t.kind = 'multi' then
    ok := a <> '' and (select string_agg(distinct c, '' order by c) from regexp_split_to_table(upper(a), '') c) = k.answer;
  else
    ok := upper(a) = k.answer;
  end if;

  select * into r from task_reviews where user_id = uid and task_id = p_task for update;
  if not ok then st := 0; d := now() + interval '1 day';
  elsif r.user_id is not null and r.last_ok and r.due > now() then st := r.stage; d := r.due;
  else
    st := least(coalesce(r.stage, 0) + 1, 6);
    d := now() + make_interval(days => steps[st]);
  end if;

  insert into task_reviews (user_id, task_id, stage, tries, correct, last_ok, due)
  values (uid, p_task, st, 1, ok::int, ok, d)
  on conflict (user_id, task_id) do update set stage = excluded.stage, tries = task_reviews.tries + 1,
    correct = task_reviews.correct + excluded.correct, last_ok = excluded.last_ok, due = excluded.due, updated_at = now();
  return jsonb_build_object('ok', ok, 'answer', k.answer, 'solution', k.solution, 'due', d);
end $$;

-- Темы с моим прогрессом
create or replace function public.task_topic_stats()
returns table (slug text, title text, section text, total bigint, seen bigint, solved bigint, due bigint)
language sql stable security definer
set search_path = public
as $$
  select p.slug, p.title, p.section, count(t.id), count(r.task_id),
    count(*) filter (where r.last_ok), count(*) filter (where r.due <= now())
  from task_topics p
  join tasks t on p.slug = any(t.topics) and t.published
  left join task_reviews r on r.task_id = t.id and r.user_id = auth.uid()
  where auth.uid() is not null
  group by p.slug, p.title, p.section, p.ord
  order by p.ord, p.title
$$;

-- Мой прогресс по темам отдельно для каждой сложности (фильтр «Сложность»)
create or replace function public.task_topic_levels()
returns table (slug text, level int, total bigint, solved bigint, due bigint)
language sql stable security definer
set search_path = public
as $$
  select p.slug, t.level, count(t.id), count(*) filter (where r.last_ok), count(*) filter (where r.due <= now())
  from task_topics p
  join tasks t on p.slug = any(t.topics) and t.published
  left join task_reviews r on r.task_id = t.id and r.user_id = auth.uid()
  where auth.uid() is not null
  group by p.slug, t.level
$$;
revoke execute on function public.task_topic_levels() from public, anon;
grant execute on function public.task_topic_levels() to authenticated, service_role;

-- Очередь: due — срок повторения подошёл; new — ещё не решал; mix — сначала повторение, потом новые; all — любые.
-- p_topics null — все темы, p_level null — любая сложность.
create or replace function public.task_queue(p_topics text[], p_mode text default 'mix', p_level int default null, p_limit int default 20)
returns setof bigint
language sql volatile security definer
set search_path = public
as $$
  select t.id
  from tasks t left join task_reviews r on r.task_id = t.id and r.user_id = auth.uid()
  where auth.uid() is not null and t.published
    and (p_topics is null or t.topics && p_topics)
    and (p_level is null or t.level = p_level)
    and case p_mode when 'due' then r.due <= now() when 'new' then r.task_id is null
                    when 'all' then true else r.task_id is null or r.due <= now() end
  order by case when p_mode = 'all' then 0 when r.task_id is null then 1 else 0 end,
           case when p_mode = 'all' then null else r.due end, random()
  limit least(greatest(coalesce(p_limit, 20), 1), 100)
$$;

create or replace function public.task_due_count()
returns bigint
language sql stable security definer
set search_path = public
as $$
  select count(*) from task_reviews r join tasks t on t.id = r.task_id and t.published
  where r.user_id = auth.uid() and r.due <= now()
$$;

-- Импорт (админ или сервер): {"topics":[{slug,title,section,ord}], "tasks":[{id,kind,body,options,unit,level,topics,source,answer,tol,solution}]}
-- Всё или ничего; задача с тем же id обновляется.
create or replace function public.tasks_import(p jsonb)
returns int
language plpgsql security definer
set search_path = public
as $$
declare x jsonb; v_id bigint; n int := 0; tp text[]; ls text; ans text; kd text; bad text;
begin
  if auth.uid() is not null and not tb_is_admin() then raise exception 'Загружать задачи может только админ'; end if;
  if jsonb_typeof(p->'tasks') is distinct from 'array' then raise exception 'В файле нет списка tasks'; end if;
  insert into task_topics (slug, title, section, ord)
  select e->>'slug', e->>'title', coalesce(e->>'section', 'Другое'), coalesce((e->>'ord')::int, 1000)
  from jsonb_array_elements(coalesce(p->'topics', '[]')) e
  on conflict (slug) do update set title = excluded.title, section = excluded.section, ord = excluded.ord;

  for x in select * from jsonb_array_elements(p->'tasks') loop
    kd := x->>'kind'; ans := btrim(x->>'answer');
    if coalesce(x->>'id', '') = '' or coalesce(x->>'body', '') = '' or coalesce(ans, '') = '' then
      raise exception 'Задача «%»: нужны id, body и answer', coalesce(x->>'id', '?'); end if;
    if jsonb_typeof(x->'topics') is distinct from 'array' then raise exception 'Задача «%»: нужен список topics', x->>'id'; end if;
    select array_agg(v) into tp from jsonb_array_elements_text(x->'topics') v;
    select v into bad from unnest(tp) v where not exists (select 1 from task_topics where slug = v) limit 1;
    if bad is not null then raise exception 'Задача «%»: нет темы «%» в topics', x->>'id', bad; end if;
    if kd = 'number' then
      if ans !~ '^-?[0-9]+(\.[0-9]+)?$' then raise exception 'Задача «%»: ответ должен быть числом с точкой', x->>'id'; end if;
    else
      select string_agg(o->>'l', '') into ls from jsonb_array_elements(coalesce(x->'options', '[]')) o;
      if ans !~ '^[A-Z]+$' or (kd = 'choice' and length(ans) <> 1) or translate(ans, coalesce(ls, ''), '') <> '' then
        raise exception 'Задача «%»: ответ не совпадает с буквами вариантов', x->>'id'; end if;
      select string_agg(distinct c, '' order by c) into ans from regexp_split_to_table(ans, '') c;
    end if;
    insert into tasks (ext_id, kind, body, options, unit, level, topics, source)
    values (x->>'id', kd, x->>'body', coalesce(x->'options', '[]'), x->>'unit', coalesce((x->>'level')::int, 2), tp, x->>'source')
    on conflict (ext_id) do update set kind = excluded.kind, body = excluded.body, options = excluded.options,
      unit = excluded.unit, level = excluded.level, topics = excluded.topics, source = excluded.source
    returning id into v_id;
    insert into task_keys (task_id, answer, tol, solution) values (v_id, ans, coalesce((x->>'tol')::numeric, 0), x->>'solution')
    on conflict (task_id) do update set answer = excluded.answer, tol = excluded.tol, solution = excluded.solution;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function public.task_answer(bigint, text), public.task_topic_stats(), public.task_queue(text[], text, int, int),
  public.task_due_count(), public.tasks_import(jsonb) from public, anon;
grant execute on function public.task_answer(bigint, text), public.task_topic_stats(), public.task_queue(text[], text, int, int),
  public.task_due_count(), public.tasks_import(jsonb) to authenticated, service_role;
notify pgrst, 'reload schema';
