// Карточки по нумерации 9-го издания: node test/cards-ed9.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };
const ids = Array.from({ length: 55 }, (_, i) => i + 2);
const seed = `window.DOMPurify = { sanitize: h => h };
window.__DB = { profiles: [{ id: 'u1', display_name: 'А', username: 'a', is_admin: false, grade: 8, course: 'campbell' }],
  chapters: ${JSON.stringify(ids.map(id => ({ id, title: 'Т' + id, kind: 'chapter', course: 'campbell', draft: false })))},
  questions: [], answers: [], attempts: [], app_settings: [], reports: [], bookmarks: [], materials: [],
  decks: ${JSON.stringify(ids.map(id => ({ id, title: 'Колода ' + id, chapter_id: id, source: 'notion', course: 'campbell' })))} };
window.__RPC = { chapter_stats: [], my_reports: [], my_deck_stats: [], material_authors: [], answerable_questions: [] };`;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext(devices['iPhone 13']);
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: seed + mock, contentType: 'text/javascript' });
    return r.abort(); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://tb.test/#cards'); await p.waitForTimeout(1200);
  const nums = (await p.locator('.deck .dch').allInnerTexts()).map(t => +t.match(/\d+/)[0]);
  ok(nums.join() === ids.join(), 'номера 2–56 по порядку, без повторов: ' + nums.join());
  const at = async n => (await p.locator('.deck').nth(n - 2).locator('.t').innerText()).trim();
  for (const [n, id] of [[6, 7], [8, 6], [9, 10], [11, 9], [19, 26], [26, 22], [43, 47], [45, 41], [51, 52]]) ok(await at(n) === 'Колода ' + id, `гл. ${n} (9-е изд.) — колода теста ${id}`);
  const heads = await p.locator('.gh').allInnerTexts();
  ok(/гл\. 26–34 · 9 /.test(heads.join('|')) && /гл\. 22–25 · 4 /.test(heads.join('|')), 'разделы: ' + heads.join(' | '));
  await p.screenshot({ path: path.join(out, 'ed9-phone.png') });
  await p.locator('.deck').nth(4).click(); await p.waitForTimeout(300);
  ok(/9-е изд\., гл\. 6/.test(await p.locator('body').innerText()), 'в окне колоды — глава 9-го издания');
  ok(!errs.length, 'без ошибок JS ' + errs.join());
  await b.close(); process.exit(fails ? 1 : 0);
})();
