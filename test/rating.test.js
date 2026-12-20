// Рейтинг: часы учёбы в общем рейтинге. node test/rating.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };
const seed = `window.DOMPurify = { sanitize: h => h };
window.__DB = { profiles: [{ id: 'u1', display_name: 'Айгерим', username: 'aigerim', is_admin: false, grade: 7, course: 'campbell' }],
  chapters: [{ id: 1, title: 'Биология', kind: 'chapter' }], questions: [], answers: [], attempts: [], app_settings: [], reports: [], bookmarks: [], materials: [] };
window.__RPC = { chapter_stats: [{ chapter_id: 1, questions: 1, with_answers: 1 }], my_reports: [], my_chapter_progress: [],
  leaderboard_all: [
    { user_id: 'u2', display_name: 'Дана', username: 'dana', points: 145, mastered: 100, reviews: 20, accuracy: 81.5, tests: 9, study_seconds: 9000 },
    { user_id: 'u1', display_name: 'Айгерим', username: 'aigerim', points: 52, mastered: 40, reviews: 10, accuracy: 70, tests: 4, study_seconds: 1500 },
    { user_id: 'u3', display_name: 'Тимур', username: 'timur', points: 30, mastered: 30, reviews: 0, accuracy: 60, tests: 3, study_seconds: 0 }] };`;
(async () => {
  const b = await chromium.launch();
  for (const [name, dev] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', devices['iPhone 13']]]) {
    const ctx = await b.newContext(dev);
    await ctx.addInitScript(() => localStorage.setItem('tb_theme', 'light'));
    await ctx.route('**/*', r => { const u = r.request().url();
      if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
      if (u.includes('supabase-js')) return r.fulfill({ body: seed + mock, contentType: 'text/javascript' });
      if (u.includes('fonts.g')) return r.continue(); return r.abort(); });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://tb.test/#rating'); await p.waitForTimeout(1200);
    const t = await p.locator('#view').innerText();
    ok(/час учёбы по таймеру/.test(t), `${name}: в пояснении сказано про часы учёбы`);
    ok(await p.locator('th', { hasText: 'Часы' }).isVisible(), `${name}: столбец «Часы» виден`);
    ok(/2,5 ч/.test(t) && /25 мин/.test(t), `${name}: часы показаны (2,5 ч и 25 мин)`);
    ok((await p.locator('tbody tr').nth(2).innerText()).includes('—'), `${name}: без часов — прочерк`);
    await p.screenshot({ path: path.join(out, `rating-${name}.png`) });
    ok(!errs.length, `${name}: без ошибок JS ${errs.join('; ')}`);
    await ctx.close();
  }
  await b.close();
  console.log(fails ? `\n${fails} FAIL` : '\nвсё ок'); process.exit(fails ? 1 : 0);
})();
