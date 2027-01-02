// Кнопки «К колодам»/«Выйти» (ссылка на тот же #cards) и кнопка «Жалоба» в шапке. node test/same-hash.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };
const seed = admin => `window.DOMPurify = { sanitize: h => h };
window.__DB = { profiles: [{ id: 'u1', display_name: 'Айгерим', username: 'u1', is_admin: ${admin}, grade: 8, course: 'campbell' }],
  chapters: [{ id: 1, title: 'Биология', kind: 'chapter' }], questions: [], answers: [], attempts: [], app_settings: [], reports: [], bookmarks: [], materials: [], ideas: [],
  decks: [{ id: 5, title: 'Гл. 1 Биология', chapter_id: 1, source: 'notion', course: 'campbell' }], cards: [{ id: 50, deck_id: 5, front: 'Q1', back: 'A1', ord: 0 }], card_reviews: [], card_log: [] };
window.__RPC = { chapter_stats: [{ chapter_id: 1, questions: 1, with_answers: 1 }], my_reports: [], my_chapter_progress: [], my_ideas_seen: null,
  my_deck_stats: [{ deck_id: 5, total: 1, due: 1, fresh: 0 }], my_card_queue: () => [{ id: 50, deck_id: 5, front: 'Q1', back: 'A1', state: 'review', step: 0, ivl: 5, ease: 2.5, reps: 2, lapses: 0, due: '2026-01-01T00:00:00Z' }] };`;
(async () => {
  const b = await chromium.launch();
  for (const [name, dev, admin] of [['desktop', { viewport: { width: 1280, height: 800 } }, false], ['phone', devices['iPhone 13'], false], ['small', { ...devices['iPhone 13'], viewport: { width: 360, height: 640 } }, false], ['admin', { viewport: { width: 820, height: 1100 } }, true]]) {
    const ctx = await b.newContext(dev);
    await ctx.addInitScript(() => localStorage.setItem('tb_theme', 'dark'));
    await ctx.route('**/*', r => { const u = r.request().url();
      if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
      if (u.includes('supabase-js')) return r.fulfill({ body: seed(admin) + mock, contentType: 'text/javascript' });
      return r.abort(); });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(4000);
    const onDecks = () => p.locator('#all').waitFor({ timeout: 2500 }).then(() => true, () => false);
    await p.goto('http://tb.test/#cards'); await onDecks();
    await p.click('#all'); await p.click('#sh'); await p.click('[data-r="3"]');
    ok(/На сегодня всё/.test(await p.locator('#view').innerText()), `${name}: занятие закончено`);
    await p.click('text=К колодам');
    ok(await onDecks(), `${name}: «К колодам» возвращает к колодам`);
    await p.goto('http://tb.test/?2#cards'); await onDecks();
    await p.click('#all'); await p.click('text=Выйти');
    ok(await onDecks(), `${name}: «Выйти» посреди занятия возвращает к колодам`);
    await p.goto('http://tb.test/?3#cards'); await onDecks();
    const btn = p.locator('header [data-complain]');
    const vis = await btn.isVisible().catch(() => false);
    ok(vis && /Жалоба/.test(await btn.innerText()), `${name}: кнопка «Жалоба» с подписью видна в шапке`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('header.top > *')].every(e => e.getBoundingClientRect().right <= innerWidth + 1)), `${name}: шапка помещается`);
    await p.screenshot({ path: path.join(out, `complain-${name}.png`) });
    if (vis) {
      await btn.click(); await p.screenshot({ path: path.join(out, `complain-dlg-${name}.png`) });
      await p.fill('#cmt', 'Не работает кнопка'); await p.click('[data-cmsend]'); await p.waitForTimeout(400);
      const r = await p.evaluate(() => window.__DB.ideas);
      ok(r.length === 1 && r[0].category === 'bug' && /Не работает кнопка/.test(r[0].message) && /Карточки/.test(r[0].message) && r[0].status === 'new', `${name}: жалоба ушла админу с названием раздела`);
    }
    ok(!errs.length, `${name}: без ошибок JS ${errs.join('; ')}`);
    await ctx.close();
  }
  await b.close(); process.exit(fails ? 1 : 0);
})();
