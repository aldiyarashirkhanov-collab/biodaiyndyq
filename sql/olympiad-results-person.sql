-- применено через Supabase MCP 21.12.2026
alter table public.olympiad_results add column if not exists person_name text;
drop policy if exists orr_insert on public.olympiad_results;
create policy orr_insert on public.olympiad_results for insert to authenticated with check (user_id = auth.uid() or public.is_admin());
