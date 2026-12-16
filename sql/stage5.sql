-- Этап 5: ответы на жалобы.
-- Админ пишет ответ на жалобу, ученик видит его в «Профиле» и на «Обзоре».
-- Запускать один раз: Supabase → SQL Editor → New query → вставить → Run. Повторный запуск безопасен.

alter table public.reports add column if not exists reply text;
alter table public.reports add column if not exists replied_at timestamptz;
alter table public.reports add column if not exists reply_seen_at timestamptz;

-- Ответить на жалобу (только админ). Пустой ответ — просто закрыть или открыть снова.
create or replace function public.report_reply(p_id text, p_reply text, p_close boolean default true)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  r text := nullif(btrim(coalesce(p_reply, '')), '');
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Отвечать на жалобы может только админ';
  end if;
  update reports set
    reply = coalesce(r, reply),
    replied_at = case when r is null then replied_at else now() end,
    reply_seen_at = case when r is null then reply_seen_at else null end,
    status = case when p_close then 'done' else 'open' end
  where id::text = p_id;
  if not found then raise exception 'Жалоба не найдена'; end if;
end $$;

-- Мои жалобы и ответы на них (последние 50)
create or replace function public.my_reports()
returns table (id text, question_id bigint, message text, created_at timestamptz, status text, reply text, replied_at timestamptz, seen boolean)
language plpgsql stable security definer
set search_path = public
as $$
begin
  return query
    select r.id::text, r.question_id::bigint, r.message::text, r.created_at::timestamptz, r.status::text,
           r.reply, r.replied_at, r.reply_seen_at is not null
    from reports r
    where r.user_id = auth.uid()
    order by r.created_at desc
    limit 50;
end $$;

-- Отметить ответы прочитанными
create or replace function public.my_reports_seen()
returns void
language sql security definer
set search_path = public
as $$
  update reports set reply_seen_at = now()
  where user_id = auth.uid() and reply is not null and reply_seen_at is null
$$;

revoke execute on function public.report_reply(text, text, boolean) from public, anon;
revoke execute on function public.my_reports() from public, anon;
revoke execute on function public.my_reports_seen() from public, anon;
grant execute on function public.report_reply(text, text, boolean) to authenticated;
grant execute on function public.my_reports() to authenticated;
grant execute on function public.my_reports_seen() to authenticated;
