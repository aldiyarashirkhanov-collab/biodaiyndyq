-- Этап 7: курсы (Кэмпбелл, Ботаника, Зоология), черновики глав и класс ученика.
-- Запускать один раз: Supabase → SQL Editor → New query → вставить → Run. Повторный запуск безопасен.
-- Номера глав в базе: Кэмпбелл 1–99, Ботаника 101–199 (глава 5 книги = 105), Зоология 201–299. Туры — от 1001.
-- Черновик (draft) — глава, которую видит только админ: туда попадают вопросы, сделанные по книгам, пока их не проверили.

-- Главы: курс и черновик
alter table public.chapters add column if not exists course text not null default 'campbell';
alter table public.chapters add column if not exists draft boolean not null default false;
alter table public.chapters drop constraint if exists chapters_course_chk;
alter table public.chapters add constraint chapters_course_chk check (course in ('campbell', 'botany', 'zoology', 'anatomy'));

-- Черновики видят только админы. Это правило «ограничивающее»: оно добавляется к уже существующим правилам чтения глав.
create or replace function public.tb_is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select is_admin from public.profiles where id = auth.uid()), false) $$;
-- Если защита строк на главах ещё выключена — включаем её вместе с обычными правилами: читать могут все вошедшие, менять — админ.
do $$ begin
  if not (select relrowsecurity from pg_class where oid = 'public.chapters'::regclass) then
    alter table public.chapters enable row level security;
    drop policy if exists chapters_read on public.chapters;
    create policy chapters_read on public.chapters for select to authenticated using (true);
    drop policy if exists chapters_admin on public.chapters;
    create policy chapters_admin on public.chapters for all to authenticated using (public.tb_is_admin()) with check (public.tb_is_admin());
  end if;
end $$;
drop policy if exists chapters_hide_drafts on public.chapters;
create policy chapters_hide_drafts on public.chapters as restrictive for select to authenticated
  using (not draft or public.tb_is_admin());

-- Материалы и колоды: к какому курсу относятся (пусто = для всех курсов). Всё, что уже есть, — Кэмпбелл.
do $$ begin
  if to_regclass('public.materials') is not null and not exists (
    select 1 from information_schema.columns where table_schema = 'public' and table_name = 'materials' and column_name = 'course') then
    alter table public.materials add column course text;
    update public.materials set course = 'campbell';
  end if;
  if to_regclass('public.decks') is not null and not exists (
    select 1 from information_schema.columns where table_schema = 'public' and table_name = 'decks' and column_name = 'course') then
    alter table public.decks add column course text;
    update public.decks set course = 'campbell';
  end if;
end $$;
do $$ begin
  if to_regclass('public.materials') is not null then
    alter table public.materials drop constraint if exists materials_course_chk;
    alter table public.materials add constraint materials_course_chk check (course is null or course in ('campbell', 'botany', 'zoology', 'anatomy'));
  end if;
  if to_regclass('public.decks') is not null then
    alter table public.decks drop constraint if exists decks_course_chk;
    alter table public.decks add constraint decks_course_chk check (course is null or course in ('campbell', 'botany', 'zoology', 'anatomy'));
  end if;
end $$;

-- Профиль: класс и выбранный курс (ученик меняет их сам)
alter table public.profiles add column if not exists grade smallint;
alter table public.profiles add column if not exists course text;
alter table public.profiles drop constraint if exists profiles_grade_chk;
alter table public.profiles add constraint profiles_grade_chk check (grade is null or grade between 1 and 11);
alter table public.profiles drop constraint if exists profiles_course_chk;
alter table public.profiles add constraint profiles_course_chk check (course is null or course in ('campbell', 'botany', 'zoology', 'anatomy'));

notify pgrst, 'reload schema';

select 'Готово: курсы и черновики включены' as результат,
  (select count(*) from public.chapters where course = 'campbell' and coalesce(kind, 'chapter') = 'chapter') as глав_кэмпбелла;
