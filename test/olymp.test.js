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
  ok(/Область/.test(list) && /через 16 дн/.test(list), 'событие с концом раньше начала — среди ближайших');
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
  const chips = await p.locator('[data-ol]').allInnerTexts();
  ok(['КБО Сениор', 'КБО-1', 'Районная олимпиада'].every(n => chips.some(c => c.startsWith(n))), 'чипы КБО Сениор, КБО-1, Районная: ' + chips.join(' | '));
  await p.click('[data-ol="КБО Сениор"]');
  let t = await p.locator('#ob').innerText();
  ok(/КБО Сеньор/.test(t) && !/Районная олимпиада по/.test(t), 'фильтр «КБО Сениор» находит и «Сеньор»');
  await p.click('[data-ol="КБО-1"]');
  ok(await p.locator('#add2').isVisible(), 'пусто по КБО-1 — есть кнопка «+ Результат: КБО-1»');
  await p.click('#add2');
  ok(await p.inputValue('#f_title') === 'КБО-1', 'название уже подставлено');
  await p.fill('#f_score', '33'); await p.fill('#f_max_score', '50'); await p.click('[data-y]'); await p.waitForTimeout(700);
  await p.click('[data-ol="КБО-1"]');
  t = await p.locator('#ob').innerText();
  ok(/33 \/ 50/.test(t), 'результат КБО-1 сохранён и виден');
  await p.click('#add'); await p.click('[data-fill="title"][data-v="Районная олимпиада"]');
  ok(await p.inputValue('#f_title') === 'Районная олимпиада', 'чип в форме подставляет название');
  await p.screenshot({ path: path.join(out, 'olymp-results.png') });
  ok(!errs.length, 'без ошибок JS ' + errs.join('; '));
  await b.close(); console.log(fails ? `\n${fails} FAIL` : '\nвсё ок'); process.exit(fails ? 1 : 0);
})();
