-- Этап 6: ученики предлагают материалы, админ проверяет.
-- Запускать один раз после sql/materials.sql: Supabase → SQL Editor → New query → вставить → Run. Повторный запуск безопасен.
-- Ученик добавляет ссылку или файл → материал «на проверке», его видят только автор и админ.
-- Админ публикует или отклоняет с причиной. Ученик может править и удалять свои материалы; после правки — снова на проверку.

alter table public.materials add column if not exists status text not null default 'published';
alter table public.materials add column if not exists review_note text;
alter table public.materials add column if not exists reviewed_at timestamptz;
alter table public.materials drop constraint if exists materials_status_chk;
alter table public.materials add constraint materials_status_chk check (status in ('pending', 'published', 'rejected'));
alter table public.materials drop constraint if exists materials_note_chk;
alter table public.materials add constraint materials_note_chk check (char_length(review_note) <= 500);
create index if not exists materials_status_idx on public.materials (status) where status <> 'published';

create or replace function public.tb_is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select is_admin from public.profiles where id = auth.uid()), false) $$;

-- Что бы ни прислал ученик: автор — он сам, статус — «на проверке», не больше 10 материалов на проверке сразу
create or replace function public.materials_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.tb_is_admin() then
    if tg_op = 'UPDATE' and new.status is distinct from old.status then new.reviewed_at := now(); end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    if (select count(*) from public.materials where created_by = auth.uid() and status = 'pending') >= 10 then
      raise exception 'У тебя уже 10 материалов на проверке. Подожди, пока админ их посмотрит.';
    end if;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.status := 'pending';
  new.review_note := null;
  new.reviewed_at := null;
  return new;
end $$;
drop trigger if exists materials_guard on public.materials;
create trigger materials_guard before insert or update on public.materials
  for each row execute function public.materials_guard();

-- Правила доступа к строкам
drop policy if exists materials_read on public.materials;
drop policy if exists materials_admin on public.materials;
drop policy if exists materials_own_ins on public.materials;
drop policy if exists materials_own_upd on public.materials;
drop policy if exists materials_own_del on public.materials;
-- опубликованное видят все; на проверке и отклонённое — только автор и админ
create policy materials_read on public.materials for select to authenticated
  using (status = 'published' or created_by = auth.uid() or public.tb_is_admin());
create policy materials_admin on public.materials for all to authenticated
  using (public.tb_is_admin()) with check (public.tb_is_admin());
create policy materials_own_ins on public.materials for insert to authenticated
  with check (created_by = auth.uid() and status = 'pending');
create policy materials_own_upd on public.materials for update to authenticated
  using (created_by = auth.uid()) with check (created_by = auth.uid() and status = 'pending');
create policy materials_own_del on public.materials for delete to authenticated
  using (created_by = auth.uid());

-- Файлы учеников лежат в папке с их id: «<id>/имя». Свои можно загружать и удалять.
drop policy if exists tb_covers_own on storage.objects;
drop policy if exists tb_materials_own on storage.objects;
create policy tb_covers_own on storage.objects for all to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);
create policy tb_materials_own on storage.objects for all to authenticated
  using (bucket_id = 'materials' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'materials' and (storage.foldername(name))[1] = auth.uid()::text);

-- Имена авторов (только имя и отметка «админ», без остальных данных профиля)
drop function if exists public.material_authors(uuid[]);
create function public.material_authors(p_ids uuid[])
returns table (id uuid, display_name text, is_admin boolean)
language sql stable security definer set search_path = public as
$$ select p.id, p.display_name, coalesce(p.is_admin, false) from public.profiles p where p.id = any(p_ids) $$;

revoke execute on function public.material_authors(uuid[]) from public, anon;
grant execute on function public.material_authors(uuid[]) to authenticated;
revoke execute on function public.tb_is_admin() from public, anon;
grant execute on function public.tb_is_admin() to authenticated;

grant select, insert, update, delete on public.materials to authenticated;
grant all on public.materials to service_role;
notify pgrst, 'reload schema';
