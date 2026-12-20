// Идеи: ученик отправляет идею, админ отвечает и меняет статус. node test/ideas.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };
const seed = (admin, ideas) => `window.DOMPurify = { sanitize: h => h };
window.__DB = { profiles: [{ id: 'u1', display_name: '${admin ? 'Алдияр' : 'Айгерим'}', username: 'u1', is_admin: ${admin}, grade: 8, course: 'campbell' }, { id: 'u2', display_name: 'Дана', username: 'dana', is_admin: false }],
  chapters: [{ id: 1, title: 'Биология', kind: 'chapter' }], questions: [], answers: [], attempts: [], app_settings: [], reports: [], bookmarks: [], materials: [],
  ideas: ${JSON.stringify(ideas)} };
window.__RPC = { chapter_stats: [{ chapter_id: 1, questions: 1, with_answers: 1 }], my_reports: [], my_chapter_progress: [],
  my_ideas_seen: (a, db) => { db.ideas.filter(r => r.user_id === 'u1' && (r.reply || r.status !== 'new')).forEach(r => r.reply_seen_at = 'now'); return null; },
  idea_reply: (a, db) => { const r = db.ideas.find(x => x.id === a.p_id); if (a.p_reply) { r.reply = a.p_reply; r.replied_at = new Date().toISOString(); r.reply_seen_at = null; } if (a.p_status && a.p_status !== r.status) { r.status = a.p_status; r.reply_seen_at = null; } return null; } };`;
async function page(b, dev, s, hash) {
  const ctx = await b.newContext(dev);
  await ctx.addInitScript(() => localStorage.setItem('tb_theme', 'light'));
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: s + mock, contentType: 'text/javascript' });
    return r.abort(); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto('http://tb.test/' + hash); await p.waitForTimeout(1000);
  return [ctx, p];
}
(async () => {
  const b = await chromium.launch();
  for (const [name, dev] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', devices['iPhone 13']]]) {
    // --- ученик ---
    const answered = [{ id: 7, user_id: 'u1', category: 'design', message: 'Сделать крупнее шрифт', status: 'planned', reply: 'Хорошая идея, сделаю!', replied_at: '2026-12-20T10:00:00Z', reply_seen_at: null, created_at: '2026-12-19T10:00:00Z' }];
    let [ctx, p] = await page(b, dev, seed(false, answered), '#home');
    const badge = name === 'desktop' ? p.locator('.rail [data-nb="ideas"]') : p.locator('.pill [data-nb="more"]');
    ok(await badge.isVisible() && (await badge.innerText()) === '1', `${name}: значок о новом ответе на идею`);
    await p.goto('http://tb.test/#ideas'); await p.waitForTimeout(800);
    let t = await p.locator('#view').innerText();
    ok(/Идеи/.test(t) && /Отправить админу/.test(t), `${name}: страница «Идеи» с формой`);
    ok(/Хорошая идея, сделаю!/.test(t) && /в планах/.test(t), `${name}: виден ответ админа и статус`);
    await p.locator('[data-cat="content"]').click();
    await p.fill('#idt', 'Добавить тесты по анатомии');
    await p.click('#ids'); await p.waitForTimeout(500);
    const db = await p.evaluate(() => window.__DB.ideas);
    ok(db.length === 2 && db[1].category === 'content' && db[1].message === 'Добавить тесты по анатомии' && db[1].user_id === 'u1', `${name}: идея сохранена в базе`);
    t = await p.locator('#idmine').innerText();
    ok(/Мои идеи · 2/.test(t) && /на рассмотрении/.test(t), `${name}: новая идея в списке «на рассмотрении»`);
    ok(await p.locator('[data-idel]').count() === 1, `${name}: удалить можно только новую идею без ответа`);
    ok(db[0].reply_seen_at === 'now' && !(await badge.isVisible()), `${name}: ответ отмечен прочитанным, значок пропал`);
    await p.screenshot({ path: path.join(out, `ideas-${name}.png`), fullPage: true });
    ok(!p.errs.length, `${name}: ученик — без ошибок JS ${p.errs.join('; ')}`);
    await ctx.close();
    // --- админ ---
    const fresh = [{ id: 11, user_id: 'u2', category: 'feature', message: 'Режим дуэли с другом', status: 'new', reply: null, reply_seen_at: null, created_at: '2026-12-20T09:00:00Z' },
      { id: 12, user_id: 'u2', category: 'bug', message: 'Таймер сбрасывается', status: 'new', reply: null, reply_seen_at: null, created_at: '2026-12-20T08:00:00Z' }];
    [ctx, p] = await page(b, dev, seed(true, fresh), '#admin');
    await p.waitForTimeout(800);
    t = await p.locator('#idl').innerText();
    ok(/Режим дуэли с другом/.test(t) && /Дана/.test(t) && /Новые · 2/.test(t), `${name}: админ видит новые идеи с автором`);
    ok((await p.locator('.tadm [data-nb="admin"]').innerText()) === '2' || name === 'phone', `${name}: значок админки считает новые идеи`);
    await p.locator('[data-itpl="11"][data-i="0"]').click();
    await p.locator('[data-ist="11"][data-s="planned"]').click(); await p.waitForTimeout(400);
    const r = await p.evaluate(() => window.__DB.ideas.find(x => x.id === 11));
    ok(r.status === 'planned' && /классная идея/.test(r.reply), `${name}: ответ и статус «в планах» сохранены`);
    t = await p.locator('#idl').innerText();
    ok(/Новые · 1/.test(t) && !/Режим дуэли/.test(t), `${name}: идея ушла из «Новых»`);
    await p.locator('[data-it="planned"]').click(); await p.waitForTimeout(400);
    ok(/Режим дуэли с другом/.test(await p.locator('#idl').innerText()), `${name}: идея во вкладке «В планах»`);
    await p.locator('#idl').screenshot({ path: path.join(out, `ideas-admin-${name}.png`) });
    ok(!p.errs.length, `${name}: админ — без ошибок JS ${p.errs.join('; ')}`);
    await ctx.close();
  }
  await b.close();
  console.log(fails ? `\n${fails} FAIL` : '\nвсё ок'); process.exit(fails ? 1 : 0);
})();
