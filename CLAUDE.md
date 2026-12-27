# biodaiyndyq — памятка для Claude

- Сайт: один файл `index.html` (vanilla JS + supabase-js). Тесты: `node test/<имя>.test.js` (Playwright + `test/mock-supabase.js`).
- **Supabase подключён** через MCP (инструменты `mcp__Supabase__*`). Проект: `khytsusyfmhpqfdplpfx` (eu-central-1).
  Миграции и загрузку контента делай сам через `apply_migration` / `execute_sql`, не проси пользователя запускать SQL.
- Номера глав: Кэмпбелл 1–99, Ботаника 101–199, Зоология 201–299, Анатомия (8 класс) 301–399, туры от 1001.
- Карточки Кэмпбелла названы и пронумерованы по **9-му изданию**, а `chapters.id`/`decks.chapter_id` (тесты) — по 12-му. Соответствие — `ED9` в `index.html`; `chapter_id` колод не перенумеровывать.
- Новые главы 7 класса загружаются черновиками (`chapters.draft = true`); публикует админ на сайте.
- Миграция `sql/stage7.sql` уже применена (колонки course/draft/grade).
- Пользователь пишет по-русски — отвечай по-русски.
- NotebookLM (`#nbk`, `#nbk?ch=ID`; старая ссылка `#nb?ch=` ведёт туда же): источники — до 5 параграфов из `chapter_texts` (ученикам не отдаются), чат с цитатами [n], студия (аудио- и видеопересказ, карта понятий, отчёты, карточки, тест, конспект), заметки в localStorage. AI-результаты по одной главе — в `chapter_notes` (summary, mindmap, podcast, video, reports), по нескольким — в localStorage.
  Функция `ai` (действия `notes`, `ask`, `podcast`, `video`, `report`) развёрнута тонкой обёрткой: импорт `supabase/functions/ai/index.ts` с raw.githubusercontent по SHA коммита — после правки функции закоммить, запушь и переразверни с новым SHA.
- Банк задач (`#tasks`, `#tasks?t=hardy,pka`): таблицы `task_topics`, `tasks`, `task_keys` (ответы, ученикам не видны), `task_reviews`; миграция `sql/tasks.sql` применена. Ответ проверяет и срок повторения назначает `task_answer`, очередь по темам — `task_queue`, загрузка — `tasks_import` (или JSON-файл на странице, админ).
  Репозиторий публичный: тексты задач с ответами сюда не коммить, загружай сразу в базу. Свои задачи имеют id `bd-…`.
