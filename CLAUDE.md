# biodaiyndyq — памятка для Claude

- Сайт: один файл `index.html` (vanilla JS + supabase-js). Тесты: `node test/<имя>.test.js` (Playwright + `test/mock-supabase.js`).
- **Supabase подключён** через MCP (инструменты `mcp__Supabase__*`). Проект: `khytsusyfmhpqfdplpfx` (eu-central-1).
  Миграции и загрузку контента делай сам через `apply_migration` / `execute_sql`, не проси пользователя запускать SQL.
- Номера глав: Кэмпбелл 1–99, Ботаника 101–199, Зоология 201–299, туры от 1001.
- Новые главы 7 класса загружаются черновиками (`chapters.draft = true`); публикует админ на сайте.
- Миграция `sql/stage7.sql` уже применена (колонки course/draft/grade).
- Пользователь пишет по-русски — отвечай по-русски.
