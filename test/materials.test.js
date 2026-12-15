// Проверка вкладки «Материалы» на поддельном Supabase.
// Запуск: node test/materials.test.js  (скриншоты — в test/out/)
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out');
fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'sql', 'materials.sql'), 'utf8');

const seed = (withTable, isAdmin = true) => `window.__DB = {
  profiles: [{ id: 'u1', display_name: 'Тест', is_admin: ${isAdmin} }],
  chapters: [{ id: 28, title: 'Протисты', kind: 'chapter' }, { id: 30, title: 'Растения', kind: 'chapter' }],
  app_settings: [] ${withTable ? `, materials: [
    { id: 1, section: 'books', title: 'Campbell Biology, 12-е издание', description: 'Основной учебник', url: 'https://drive.google.com/file/d/abc', chapter_ids: [28,29,30,31], created_at: new Date().toISOString() },
    { id: 2, section: 'olymp', title: 'Сборник задач IBO 2015–2020', url: 'https://example.org/ibo.pdf', chapter_ids: [], cover_path: 'c1.jpg', created_at: '2025-01-01T00:00:00Z' },
    { id: 3, section: 'notes', title: 'Конспект: Протисты', file_path: 'f.pdf', file_name: 'протисты.pdf', file_size: 2400000, chapter_ids: [28], created_at: '2025-03-01T00:00:00Z' },
    { id: 4, section: 'video', title: 'Лекция: фотосинтез', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', chapter_ids: [30], created_at: '2025-02-01T00:00:00Z' }
  ]` : ''} };`;

async function page(browser, opts, s) {
  const ctx = await browser.newContext(opts);
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith('http://tb.test/')) {
      if (u.endsWith('/sql/materials.sql')) return r.fulfill({ body: sql, contentType: 'text/plain' });
      return r.fulfill({ body: html, contentType: 'text/html' });
    }
    if (u.includes('supabase-js')) return r.fulfill({ body: s + mock, contentType: 'text/javascript' });
    return r.abort();
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.errs = errs; return p;
}
const assert = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok -', m); };

(async () => {
  const b = await chromium.launch();
  // 1. Нет таблицы → админ видит инструкцию
  let p = await page(b, { viewport: { width: 390, height: 844 } }, seed(false));
  await p.goto('http://tb.test/#mat'); await p.waitForSelector('#cpsql');
  assert(true, 'без таблицы админ видит кнопку «Скопировать SQL»');
  await p.close();

  // 2. Телефон: сетка, разделы, нижнее меню
  p = await page(b, { ...devices['iPhone 13'] }, seed(true));
  await p.goto('http://tb.test/#mat'); await p.waitForSelector('.mat');
  assert(await p.locator('.mat').count() === 4, '4 карточки');
  assert(await p.locator('.mnew').count() === 1, 'метка «Новое» у свежего');
  assert(await p.locator('.pill a, .pill button').count() === 5, 'в «таблетке» 5 пунктов');
  await p.screenshot({ path: path.join(out, 'phone-all.png'), fullPage: true });
  await p.click('[data-s=video]'); assert(await p.locator('.mat').count() === 1, 'фильтр «Видео»');
  await p.click('.mat [data-open]'); await p.waitForSelector('.yt iframe');
  assert((await p.getAttribute('.yt iframe', 'src')).includes('youtube-nocookie.com/embed/dQw4w9WgXcQ'), 'видео открывается во встроенном плеере');
  await p.screenshot({ path: path.join(out, 'phone-video.png') });
  await p.click('[data-n]');
  // добавление
  await p.click('[data-s=all]'); await p.click('#madd');
  await p.fill('#m_tt', 'Новая книга'); await p.fill('#m_url', 'ftp://bad');
  await p.click('[data-y]'); assert((await p.textContent('#m_er')).includes('https://'), 'плохая ссылка не проходит');
  await p.fill('#m_url', 'https://drive.google.com/x'); await p.fill('#m_ch', '28, 40-42');
  await p.setInputFiles('#m_cv', { name: 'c.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAEklEQVR42mNgYPj/n4GBgQEAJAADAc/k1QcAAAAASUVORK5CYII=', 'base64') });
  await p.waitForSelector('#m_pv img');
  await p.screenshot({ path: path.join(out, 'phone-form.png') });
  await p.click('[data-y]'); await p.waitForSelector('.ov', { state: 'detached' });
  const added = await p.evaluate(() => window.__DB.materials.find(m => m.title === 'Новая книга'));
  assert(added && added.cover_path && JSON.stringify(added.chapter_ids) === '[28,40,41,42]', 'материал сохранён с обложкой и главами');
  assert(await p.evaluate(() => Object.keys(window.__FILES).some(k => k.startsWith('covers/'))), 'обложка загружена в бакет covers');
  // удаление
  await p.click(`[data-medit="${added.id}"]`); p.once('dialog', d => d.accept());
  await p.click('[data-x]'); await p.click('.ov:last-child [data-y]'); await p.waitForTimeout(200);
  assert(!(await p.evaluate(() => window.__DB.materials.some(m => m.title === 'Новая книга'))), 'удаление');
  assert(!(await p.evaluate(() => Object.keys(window.__FILES).some(k => k.startsWith('covers/')))), 'обложка удалена из бакета');
  // окно главы
  await p.evaluate(() => location.hash = '#tests'); await p.waitForSelector('.ch');
  await p.locator('.ch', { hasText: 'Протисты' }).first().click(); await p.waitForSelector('#cmat .mchip');
  assert(await p.locator('#cmat .mchip').count() === 2, 'в окне главы 28 — 2 материала');
  await p.screenshot({ path: path.join(out, 'phone-chapter.png') });
  assert(p.errs.length === 0, 'нет ошибок JS: ' + p.errs.join(' | '));
  await p.close();

  // 3. iPad, обычный участник
  p = await page(b, { ...devices['iPad (gen 7)'] }, seed(true, false));
  await p.goto('http://tb.test/#mat'); await p.waitForSelector('.mat');
  assert(await p.locator('#madd').count() === 0 && await p.locator('[data-medit]').count() === 0, 'участник не видит кнопок админа');
  await p.screenshot({ path: path.join(out, 'ipad.png'), fullPage: true });
  assert(p.errs.length === 0, 'нет ошибок JS на iPad');
  await b.close();
  console.log('ALL OK');
})().catch(e => { console.error(e); process.exit(1); });
