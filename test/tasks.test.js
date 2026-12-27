// Банк задач: темы, решение, проверка, итог, импорт. node test/tasks.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };
const seed = admin => `window.DOMPurify = { sanitize: h => h }; window.__CALLS = [];
window.__DB = { profiles: [{ id: 'u1', display_name: 'Айгерим', is_admin: ${admin}, grade: 8, course: 'campbell' }], chapters: [{ id: 1, title: 'Б', kind: 'chapter' }], questions: [], materials: [], ideas: [], app_settings: [], task_topics: [{ slug: 'hardy', books: 'Айала, т. 3' }, { slug: 'pka', books: null }],
  tasks: [{ id: 1, kind: 'number', body: 'Найди 2pq', options: [], unit: '%', level: 1, topics: ['hardy'] },
    { id: 2, kind: 'multi', body: 'Выбери условия', options: [{ l: 'A', h: 'а' }, { l: 'B', h: 'б' }, { l: 'C', h: 'в' }], level: 2, topics: ['hardy', 'pka'] },
    { id: 3, kind: 'choice', body: 'Какой буфер', options: [{ l: 'A', h: 'а' }, { l: 'B', h: 'б' }], level: 2, topics: ['pka'] }] };
const KEY = { 1: '3.92', 2: 'AC', 3: 'B' };
window.__RPC = { chapter_stats: [], my_reports: [], task_due_count: 2,
  task_topic_stats: [{ slug: 'pka', title: 'pKa и буферы', section: 'Биохимия', total: 2, seen: 0, solved: 0, due: 0 }, { slug: 'hardy', title: 'Харди–Вайнберг', section: 'Эволюция', total: 2, seen: 2, solved: 1, due: 2 }],
  task_topic_levels: [{ slug: 'pka', level: 2, total: 2, solved: 0, due: 0 }, { slug: 'hardy', level: 1, total: 1, solved: 1, due: 1 }, { slug: 'hardy', level: 2, total: 1, solved: 0, due: 1 }],
  task_queue: (a, db) => { window.__CALLS.push(['queue', a]); return a.p_mode === 'due' && a.p_level === 3 ? [] : db.tasks.filter(t => !a.p_topics || t.topics.some(x => a.p_topics.includes(x))).map(t => t.id); },
  task_answer: a => { window.__CALLS.push(['answer', a]); return { ok: a.p_answer.replace(',', '.') === KEY[a.p_task], answer: KEY[a.p_task], solution: 'Решение тут', due: new Date(Date.now() + 864e5 * 3).toISOString() }; },
  tasks_import: a => { window.__CALLS.push(['import', a]); return a.p.tasks.length; } };`;
async function open(b, dev, s, hash) {
  const ctx = await b.newContext(dev); await ctx.addInitScript(() => localStorage.setItem('tb_theme', 'light'));
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: s + mock, contentType: 'text/javascript' }); return r.abort(); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto('http://tb.test/' + hash); await p.waitForTimeout(900); return [ctx, p];
}
(async () => {
  const b = await chromium.launch();
  for (const [name, dev] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', devices['iPhone 13']]]) {
    let [ctx, p] = await open(b, dev, seed(false), '#tasks');
    const badge = name === 'desktop' ? p.locator('.rail [data-nb="tasks"]') : p.locator('.pill [data-nb="more"]');
    ok((await badge.innerText()) === '2', `${name}: значок «пора повторить»`);
    ok(!(await p.locator('#tkf').count()), `${name}: ученик не видит импорт`);
    await p.fill('#tks', 'харди'); ok(await p.locator('.tkc').count() === 1, `${name}: поиск темы`); await p.fill('#tks', '');
    await p.click('[data-sec="Биохимия"]'); ok(await p.locator('.tkc').count() === 1, `${name}: фильтр раздела`); await p.click('[data-sec=""]');
    await p.click('[data-lv="1"]'); ok(await p.locator('.tkc').count() === 1 && /1 из 1/.test(await p.locator('.tkc').innerText()), `${name}: сложность фильтрует темы и счётчик`);
    await p.screenshot({ path: path.join(out, `tasks-level-${name}.png`) });
    await p.click('[data-lv="3"]'); ok(await p.locator('.tkc').count() === 0, `${name}: нет тем такой сложности`);
    await p.click('[data-lv="0"]'); ok(await p.locator('.tkc').count() === 2, `${name}: любая сложность — все темы`);
    await p.click('[data-tp="hardy"]'); await p.screenshot({ path: path.join(out, `tasks-${name}.png`), fullPage: true });
    ok(await p.evaluate(() => { const s = document.querySelector('.tkseg').getBoundingClientRect(); return [...document.querySelectorAll('.tkseg button')].every(b => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().right <= s.right + 1); }), `${name}: сложность помещается`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: нет горизонтальной прокрутки`);
    await p.click('[data-mix]'); await p.waitForTimeout(300);
    const calls = () => p.evaluate(() => window.__CALLS);
    ok(JSON.stringify((await calls())[0][1].p_topics) === '["hardy"]', `${name}: очередь по выбранной теме`);
    await p.click('#tko'); ok((await calls()).length === 1, `${name}: пустой ответ не отправляется`);
    await p.fill('#tkn', '3,92'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    let t = await p.locator('#tkr').innerText();
    ok(/Верно/.test(t) && /3,92 %/.test(t) && /Решение тут/.test(t) && /через 3 дня/.test(t) && /Почитать по теме: Айала, т. 3/.test(t), `${name}: число проверено, видно решение и срок`);
    await p.click('#tkx'); await p.click('[data-l="C"]'); await p.click('[data-l="B"]'); await p.click('#tko'); await p.waitForTimeout(200);
    ok((await calls()).at(-1)[1].p_answer === 'BC' && await p.locator('.opt.ok').count() === 2 && await p.locator('.opt.bad').count() === 1, `${name}: несколько ответов, ошибка подсвечена`);
    await p.screenshot({ path: path.join(out, `tasks-run-${name}.png`), fullPage: true });
    await p.click('#tkx'); ok(/Верно 1 из 2/.test(await p.locator('#view').innerText()), `${name}: итог`);
    await p.click('#tkb'); await p.waitForTimeout(300);
    await p.click('[data-lv="3"]'); await p.click('[data-go="due"]'); await p.waitForTimeout(200);
    ok(/Повторять пока нечего/.test(await p.locator('#view').innerText()), `${name}: пустая очередь`);
    await p.goto('http://tb.test/#tasks?t=pka'); await p.waitForTimeout(500);
    ok(await p.locator('.tkc.on [data-tp="pka"]').count() === 1 && await p.locator('.tkc.on').count() === 1, `${name}: ссылка на тему`);
    await p.click('[data-tgo="pka"]'); await p.waitForTimeout(200); ok(JSON.stringify((await calls()).at(-1)[1].p_topics) === '["pka"]', `${name}: карточка сразу открывает задачи темы`);
    ok(!p.errs.length, `${name}: без ошибок JS ${p.errs.join('; ')}`); await ctx.close();
    [ctx, p] = await open(b, dev, seed(true), '#tasks');
    const file = s => ({ name: 't.json', mimeType: 'application/json', buffer: Buffer.from(s) });
    await p.setInputFiles('#tkf', file('{"tasks":[{"id":"x"}]}')); await p.waitForTimeout(400);
    ok((await p.evaluate(() => window.__CALLS)).some(c => c[0] === 'import'), `${name}: админ загружает JSON`);
    await p.setInputFiles('#tkf', file('oops')); await p.waitForTimeout(300);
    ok(/Это не JSON/.test(await p.locator('.dlg').innerText()), `${name}: понятная ошибка файла`);
    ok(!p.errs.length, `${name}: админ — без ошибок JS ${p.errs.join('; ')}`); await ctx.close();
  }
  await b.close(); console.log(fails ? `\n${fails} FAIL` : '\nвсё ок'); process.exit(fails ? 1 : 0);
})();
