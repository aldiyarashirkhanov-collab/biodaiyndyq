// Материалы от учеников (этап 6) в браузере на поддельном Supabase: node test/stage6.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };

const T = '2026-12-15T09:00:00Z';
// u1 — тот, кто вошёл; u9 — админ-автор библиотеки; u2 — другой ученик
const seed = admin => `window.DOMPurify = { sanitize: h => h };
window.__DB = { profiles: [{ id: 'u1', display_name: 'Алдияр', username: 'aldiyar', is_admin: ${admin} }, { id: 'u2', display_name: 'Дана' }, { id: 'u9', display_name: 'Админ', is_admin: true }],
  chapters: [{ id: 28, title: 'Протисты', kind: 'chapter' }], questions: [], answers: [], attempts: [], app_settings: [], reports: [],
  materials: [
    { id: 1, section: 'books', title: 'Campbell Biology', url: 'https://drive.google.com/a', chapter_ids: [], status: 'published', created_by: 'u9', created_at: '2025-01-01T00:00:00Z' },
    { id: 2, section: 'notes', title: 'Конспект Даны: протисты', url: 'https://drive.google.com/b', chapter_ids: [28], status: 'published', created_by: 'u2', created_at: '${T}' },
    { id: 3, section: 'notes', title: 'Мой конспект: мейоз', url: 'https://drive.google.com/c', chapter_ids: [], status: 'published', created_by: 'u1', created_at: '${T}' },
    ${admin
    ? `{ id: 4, section: 'video', title: 'Лекция Даны', url: 'https://youtu.be/dQw4w9WgXcQ', chapter_ids: [], status: 'pending', created_by: 'u2', created_at: '${T}' },
       { id: 5, section: 'notes', title: 'Шпаргалка Даны', url: 'https://drive.google.com/e', chapter_ids: [], status: 'pending', created_by: 'u2', created_at: '${T}' }`
    : `{ id: 6, section: 'notes', title: 'Мой черновик', url: 'https://drive.google.com/f', chapter_ids: [], status: 'pending', created_by: 'u1', created_at: '${T}' },
       { id: 7, section: 'notes', title: 'Отклонённый файл', url: 'https://drive.google.com/g', chapter_ids: [], status: 'rejected', review_note: 'Ссылка не открывается', created_by: 'u1', created_at: '${T}' }`}
  ] };
window.__RPC = { chapter_stats: [{ chapter_id: 28, questions: 3, with_answers: 3 }], my_reports: [],
  material_authors: (a, db) => db.profiles.filter(p => a.p_ids.includes(p.id)).map(p => ({ id: p.id, display_name: p.display_name, is_admin: !!p.is_admin })) };`;

async function open(b, dev, hash, admin) {
  const ctx = await b.newContext(dev);
  await ctx.addInitScript(() => localStorage.setItem('tb_theme', 'light'));
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: seed(admin) + mock, contentType: 'text/javascript' });
    if (u.includes('fonts.g')) return r.continue(); return r.abort(); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto('http://tb.test/' + hash); await p.waitForTimeout(1000);
  return p;
}
const db = p => p.evaluate(() => window.__DB.materials);

(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });

  // ---- ученик, iPad ----
  let p = await open(b, devices['iPad (gen 7)'], '#mat', false);
  ok(await p.locator('#madd').innerText() === '+ Предложить', 'ученик видит «+ Предложить»');
  const titles = await p.locator('#mlist .mt').allInnerTexts();
  ok(titles.length === 3 && !titles.includes('Мой черновик'), 'в библиотеке только опубликованное: ' + titles.join(', '));
  const dana = p.locator('#mlist .mat', { hasText: 'Конспект Даны' });
  ok(/добавил\(а\) Дана/.test(await dana.innerText()), 'под материалом ученика — имя автора');
  ok(!/добавил/.test(await p.locator('#mlist .mat', { hasText: 'Campbell Biology' }).innerText()), 'у материалов админа подписи нет');
  ok(await dana.locator('[data-medit]').count() === 0 && await p.locator('#mlist .mat', { hasText: 'Мой конспект' }).locator('[data-medit]').count() === 1, 'править можно только своё');
  const mine = p.locator('.mrev');
  ok(/Мои предложения/.test(await mine.innerText()) && /на проверке/.test(await mine.innerText()) && /отклонено/.test(await mine.innerText()) && /Ссылка не открывается/.test(await mine.innerText()), '«Мои предложения»: статусы и причина отказа');
  await p.screenshot({ path: path.join(out, 's6-student-ipad.png'), fullPage: true });

  await p.click('#madd');
  ok(/Предложить материал/.test(await p.locator('dialog, .dlg, [role=dialog]').first().innerText()) && /до 20 МБ/.test(await p.locator('summary').innerText()), 'окно «Предложить материал», лимит файла 20 МБ');
  await p.fill('#m_tt', 'Схемы по генетике'); await p.selectOption('#m_sec', 'notes');
  await p.click('details summary');
  await p.setInputFiles('#m_f', { name: 'схемы.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
  await p.click('[data-y]'); await p.waitForTimeout(500);
  const added = (await db(p)).find(m => m.title === 'Схемы по генетике');
  ok(added && /^u1\//.test(added.file_path), 'файл ученика ложится в его папку: ' + added?.file_path);
  ok(/Отправлено на проверку/.test(await p.locator('.toast').last().innerText().catch(() => '')), 'тост «Отправлено на проверку»');

  await p.locator('.mrev .mrv', { hasText: 'Отклонённый файл' }).locator('[data-medit]').click();
  ok(await p.locator('[data-x]').count() === 1, 'своё можно удалить');
  await p.click('[data-x]'); await p.locator('.dlg [data-y], dialog [data-y]').last().click(); await p.waitForTimeout(500);
  ok(!(await db(p)).some(m => m.id === 7), 'отклонённый материал удалён');
  ok(p.errs.length === 0, 'нет ошибок JS: ' + p.errs.join(' | '));
  await p.close();

  // ---- ученик, телефон ----
  p = await open(b, devices['iPhone 13'], '#mat', false);
  await p.screenshot({ path: path.join(out, 's6-student-phone.png'), fullPage: true });
  ok(p.errs.length === 0, 'телефон: нет ошибок JS');
  await p.close();

  // ---- админ ----
  p = await open(b, devices['iPad (gen 7)'], '#mat', true);
  ok(await p.locator('.rail [data-nb="mat"]').innerText() === '2', 'у админа значок «2» на «Материалах»');
  ok(await p.locator('.mrev .mrv').count() === 2 && /от Дана/.test(await p.locator('.mrev').innerText()), 'блок «На проверке»: 2 материала с автором');
  ok(await p.locator('#cps6').count() === 0, 'подсказки про SQL нет — этап 6 установлен');
  await p.screenshot({ path: path.join(out, 's6-admin-ipad.png'), fullPage: true });
  await p.locator('.mrv', { hasText: 'Лекция Даны' }).locator('[data-pub]').click(); await p.waitForTimeout(500);
  ok((await db(p)).find(m => m.id === 4).status === 'published', 'опубликовано');
  ok(/Лекция Даны/.test(await p.locator('#mlist').innerText()) && await p.locator('.rail [data-nb="mat"]').innerText() === '1', 'материал в библиотеке, значок «1»');
  await p.locator('.mrv', { hasText: 'Шпаргалка Даны' }).locator('[data-rej]').click();
  await p.locator('[data-t="Такой материал уже есть"]').click();
  await p.screenshot({ path: path.join(out, 's6-admin-reject.png') });
  await p.locator('.btn.warn[data-y]').click(); await p.waitForTimeout(500);
  const r5 = (await db(p)).find(m => m.id === 5);
  ok(r5.status === 'rejected' && r5.review_note === 'Такой материал уже есть', 'отклонено с причиной');
  ok(await p.locator('.mrev').count() === 0 && await p.locator('.rail [data-nb="mat"]').isHidden(), 'очередь пуста, значка нет');
  ok(p.errs.length === 0, 'админ: нет ошибок JS: ' + p.errs.join(' | '));
  await b.close();
  console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
})();
