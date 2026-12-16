-- ===== Вкладка «Материалы» =====
-- Запустить один раз: Supabase → SQL Editor → вставить → Run.
-- Можно запускать повторно: ничего не сломается.

create table if not exists public.materials (
  id          bigint generated always as identity primary key,
  section     text not null default 'books' check (section in ('books','olymp','notes','video')),
  title       text not null check (length(title) between 1 and 200),
  description text check (length(description) <= 1000),
  url         text check (url ~* '^https?://'),          -- внешняя ссылка (Drive, YouTube и т.п.)
  file_path   text,                                       -- файл в приватном бакете «materials»
  file_name   text,
  file_size   bigint,
  cover_path  text,                                       -- обложка в публичном бакете «covers»
  chapter_ids int[] not null default '{}',                -- к каким главам относится
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid()
);
create index if not exists materials_chapters_idx on public.materials using gin (chapter_ids);

alter table public.materials enable row level security;

drop policy if exists materials_read  on public.materials;
drop policy if exists materials_admin on public.materials;
-- смотреть могут все, кто вошёл
create policy materials_read on public.materials for select to authenticated using (true);
-- добавлять, менять и удалять — только админ
create policy materials_admin on public.materials for all to authenticated
  using      (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));

-- ===== Хранилище =====
-- covers — обложки (картинки до 5 МБ, открываются по прямой ссылке)
-- materials — файлы (до 50 МБ, закрытые: открываются только по временной ссылке после входа)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('covers', 'covers', true, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit)
values ('materials', 'materials', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists tb_covers_admin    on storage.objects;
drop policy if exists tb_materials_read  on storage.objects;
drop policy if exists tb_materials_admin on storage.objects;

create policy tb_covers_admin on storage.objects for all to authenticated
  using      (bucket_id = 'covers' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin))
  with check (bucket_id = 'covers' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));

create policy tb_materials_read on storage.objects for select to authenticated
  using (bucket_id = 'materials');

create policy tb_materials_admin on storage.objects for all to authenticated
  using      (bucket_id = 'materials' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin))
  with check (bucket_id = 'materials' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));

-- Права на таблицу: новые проекты Supabase не выдают их сами. Какие строки видны, решают правила RLS выше.
grant select, insert, update, delete on public.materials to authenticated;
grant all on public.materials to service_role;
notify pgrst, 'reload schema';
