// Олимпиады: календарь (даты) и результаты (КБО Сениор, КБО-1, районная). node test/olymp.test.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };
const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const seed = `window.DOMPurify = { sanitize: h => h };
window.__DB = { profiles: [{ id: 'u1', display_name: 'Айгерим', username: 'aigerim', is_admin: true, grade: 7, course: 'campbell' }, { id: 'u2', display_name: 'Дана', username: 'dana' }],
  chapters: [{ id: 1, title: 'Биология', kind: 'chapter' }], questions: [], answers: [], attempts: [], app_settings: [], reports: [], bookmarks: [], materials: [], olympiad_archive: [],
  olympiad_events: [{ id: 10, title: 'Область', starts_on: '${d(16)}', ends_on: '${d(-12)}', note: 'опечатка в месяце' }, { id: 11, title: 'Старая', starts_on: '${d(-40)}', ends_on: null }],
  olympiad_results: [{ id: 1, user_id: 'u2', title: 'КБО Сеньор', stage: 'I тур', held_on: '${d(-30)}', score: 40, max_score: 60, award: 'Диплом II степени' },
    { id: 2, user_id: 'u1', title: 'Районная олимпиада по биологии', held_on: '${d(-50)}', score: 55, max_score: 60 }] };
window.__RPC = { chapter_stats: [], my_reports: [], my_chapter_progress: [] };`;
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem('tb_theme', 'light'));
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: seed + mock, contentType: 'text/javascript' });
    return r.abort(); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('tb_otab', 'cal'));
  await p.goto('http://tb.test/#olymp'); await p.waitForTimeout(1200);
  const list = await p.locator('#ob > .list').innerText().catch(() => '');
  ok(/Область/.test(list) && /через 1[56] дн/.test(list), 'событие с концом раньше начала — среди ближайших');
  ok(!/Старая/.test(list), 'прошедшее событие не среди ближайших');
  // форма: конец раньше начала отклоняется
  await p.click('#add'); await p.fill('#f_title', 'Тест'); await p.fill('#f_starts_on', d(10)); await p.fill('#f_ends_on', d(5));
  await p.click('[data-y]'); await p.waitForTimeout(300);
  ok(await p.locator('#f_title').isVisible(), 'форма не закрылась при неправильных датах');
  ok(/раньше даты начала/.test(await p.locator('body').innerText()), 'показано предупреждение о датах');
  ok(await p.locator('#fl_title option[value="КБО-1"]').count() === 1, 'в названии события есть подсказки');
  await p.click('[data-n]');
  // результаты
  await p.click('[data-t="res"]'); await p.waitForTimeout(600);
  let t = await p.locator('#ob').innerText();
  ok(await p.locator('[data-p]').count() === 2 && /Айгерим/.test(t) && /Дана/.test(t), 'результаты — список участников');
  ok(!/Диплом II степени[\s\S]*55 \/ 60/.test(t), 'в списке нет россыпи результатов');
  await p.click('[data-p="u:u2"]'); await p.waitForTimeout(200);
  t = await p.locator('#ob').innerText();
  ok(/Дана/.test(t) && /КБО Сеньор/.test(t) && /40 \/ 60/.test(t) && !/Районная/.test(t), 'нажал на участника — только его результаты');
  await p.click('#add'); ok(await p.inputValue('#f_who') === 'Дана', 'админ добавляет результат — участник подставлен');
  await p.fill('#f_who', 'Мирас'); await p.click('[data-fill="title"][data-v="КБО-1"]'); await p.fill('#f_score', '33'); await p.fill('#f_max_score', '50');
  await p.click('[data-y]'); await p.waitForTimeout(700);
  t = await p.locator('#ob').innerText();
  ok(/Мирас/.test(t) && /33 \/ 50/.test(t), 'результат участника без аккаунта сохранён и открыт его профиль');
  await p.screenshot({ path: path.join(out, 'olymp-person.png') }); await p.click('#bk'); await p.waitForTimeout(200);
  ok(await p.locator('[data-p]').count() === 3, 'в списке появился Мирас');
  await p.screenshot({ path: path.join(out, 'olymp-results.png') });
  ok(!errs.length, 'без ошибок JS ' + errs.join('; '));
  await b.close(); console.log(fails ? `\n${fails} FAIL` : '\nвсё ок'); process.exit(fails ? 1 : 0);
})();
