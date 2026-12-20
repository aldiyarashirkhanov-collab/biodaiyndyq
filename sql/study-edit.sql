-- Исправление засечённого времени: только своя сессия и только в меньшую сторону (минимум 1 минута).
-- Конец сессии сдвигается раньше на столько же, на сколько уменьшено время.
create or replace function public.edit_study(p_id bigint, p_seconds int)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_sec int;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select seconds into v_sec from study_sessions where id = p_id and user_id = uid for update;
  if v_sec is null then raise exception 'not found'; end if;
  if p_seconds is null or p_seconds < 60 then raise exception 'too short'; end if;
  if p_seconds > v_sec then raise exception 'too long'; end if;
  update study_sessions
     set seconds = p_seconds,
         ended_at = greatest(started_at + interval '1 second', ended_at - make_interval(secs => v_sec - p_seconds))
   where id = p_id;
  return p_seconds;
end $$;
revoke execute on function public.edit_study(bigint, int) from public, anon;
grant execute on function public.edit_study(bigint, int) to authenticated;
