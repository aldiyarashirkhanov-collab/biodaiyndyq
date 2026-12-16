-- Права на новые таблицы (Supabase больше не выдаёт их автоматически). Доступ к строкам по-прежнему ограничивают правила RLS.
do $$
declare t text;
begin
  foreach t in array array['study_subjects','study_sessions','study_prefs','study_live','materials','ai_usage','ai_cache','ai_advice'] loop
    if to_regclass('public.' || t) is not null then
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
      execute format('grant all on public.%I to service_role', t);
    end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
select c.relname as таблица, c.relrowsecurity as rls_включён,
       has_table_privilege('authenticated', c.oid, 'select') as права_есть
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relname in ('study_subjects','study_sessions','study_prefs','study_live','materials','ai_usage','ai_cache','ai_advice')
order by 1;
