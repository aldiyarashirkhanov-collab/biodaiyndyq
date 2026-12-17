-- Ноутбук AI: видеопересказ и отчёты (брифинг, пособие, FAQ, словарь…) кэшируются по главе.
alter table public.chapter_notes add column if not exists video jsonb, add column if not exists reports jsonb not null default '{}'::jsonb;
