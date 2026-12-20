-- Идеи участников: ученик предлагает идею, админ видит все, меняет статус и отвечает.
-- Применено через Supabase MCP. Повторный запуск безопасен.

create table if not exists public.ideas (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  category text not null default 'other' check (category in ('feature', 'improve', 'content', 'design', 'bug', 'other')),
  message text not null check (char_length(btrim(message)) between 3 and 2000),
  status text not null default 'new' check (status in ('new', 'planned', 'done', 'rejected')),
  reply text,
  replied_at timestamptz,
  reply_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ideas_user_idx on public.ideas (user_id, created_at desc);
create index if not exists ideas_status_idx on public.ideas (status, created_at desc);

alter table public.ideas enable row level security;

drop policy if exists ideas_select on public.ideas;
create policy ideas_select on public.ideas for select to authenticated
  using (user_id = (select auth.uid()) or public.tb_is_admin());

drop policy if exists ideas_insert on public.ideas;
create policy ideas_insert on public.ideas for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'new' and reply is null and replied_at is null);

-- Удалить: автор — пока идея новая и без ответа; админ — любую
drop policy if exists ideas_delete on public.ideas;
create policy ideas_delete on public.ideas for delete to authenticated
  using ((user_id = (select auth.uid()) and status = 'new' and reply is null) or public.tb_is_admin());

-- Менять напрямую может только админ (ответы и прочтение — через функции ниже)
drop policy if exists ideas_update on public.ideas;
create policy ideas_update on public.ideas for update to authenticated
  using (public.tb_is_admin()) with check (public.tb_is_admin());

grant select, insert, delete, update on public.ideas to authenticated;
revoke all on public.ideas from anon;

-- Ответ / смена статуса (только админ). Пустой ответ — только статус.
create or replace function public.idea_reply(p_id bigint, p_reply text, p_status text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare r text := nullif(btrim(coalesce(p_reply, '')), '');
begin
  if not public.tb_is_admin() then raise exception 'Отвечать на идеи может только админ'; end if;
  if p_status is not null and p_status not in ('new', 'planned', 'done', 'rejected') then raise exception 'Неизвестный статус'; end if;
  update ideas set
    reply = coalesce(r, reply),
    replied_at = case when r is null then replied_at else now() end,
    reply_seen_at = case when r is null and coalesce(p_status, status) = status then reply_seen_at else null end,
    status = coalesce(p_status, status)
  where id = p_id;
  if not found then raise exception 'Идея не найдена'; end if;
end $$;

-- Отметить ответы и смену статуса прочитанными
create or replace function public.my_ideas_seen()
returns void
language sql security definer
set search_path = public
as $$
  update ideas set reply_seen_at = now()
  where user_id = auth.uid() and reply_seen_at is null and (reply is not null or status <> 'new')
$$;

revoke execute on function public.idea_reply(bigint, text, text) from public, anon;
revoke execute on function public.my_ideas_seen() from public, anon;
grant execute on function public.idea_reply(bigint, text, text) to authenticated;
grant execute on function public.my_ideas_seen() to authenticated;
