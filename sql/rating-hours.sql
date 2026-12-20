-- Рейтинг: в очки входят часы учёбы по таймеру (10 очков за час, то есть 1 очко за 6 минут).
drop function if exists public.leaderboard_all(integer);
create function public.leaderboard_all(p_days integer default null)
returns table(user_id uuid, display_name text, username text, points bigint, mastered bigint, reviews bigint, accuracy numeric, tests bigint, study_seconds bigint)
language sql stable security definer set search_path to 'public' as $$
  with t as (
    select x.user_id,
           count(distinct x.question_id) filter (where x.is_correct) as mastered,
           count(*) as answered, count(*) filter (where x.is_correct) as correct,
           count(distinct x.attempt_id) as tests
    from public.attempt_answers x
    where p_days is null or x.created_at >= now() - make_interval(days => p_days)
    group by x.user_id
  ), c as (
    select l.user_id, count(*) as reviews from public.card_log l
    where p_days is null or l.created_at >= now() - make_interval(days => p_days)
    group by l.user_id
  ), s as (
    select ss.user_id, sum(ss.seconds)::bigint as secs from public.study_sessions ss
    where p_days is null or ss.started_at >= now() - make_interval(days => p_days)
    group by ss.user_id
  )
  select p.id, p.display_name, p.username,
         coalesce(t.mastered, 0) + coalesce(c.reviews, 0) + coalesce(s.secs, 0) / 360,
         coalesce(t.mastered, 0), coalesce(c.reviews, 0),
         round(100.0 * t.correct / nullif(t.answered, 0), 1),
         coalesce(t.tests, 0), coalesce(s.secs, 0)
  from public.profiles p
  left join t on t.user_id = p.id
  left join c on c.user_id = p.id
  left join s on s.user_id = p.id
  where auth.uid() is not null and (t.user_id is not null or c.user_id is not null or s.user_id is not null)
  order by 4 desc, 7 desc nulls last
  limit 200
$$;
revoke execute on function public.leaderboard_all(integer) from public, anon;
grant execute on function public.leaderboard_all(integer) to authenticated, service_role;
