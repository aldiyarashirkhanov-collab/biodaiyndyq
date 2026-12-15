// Скриншоты редизайна на поддельном Supabase: node test/redesign.shots.js → test/out/rd-*.png
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
const seed = `window.__DB = { profiles: [{ id: 'u1', display_name: 'Алдияр Аширханов', username: 'aldiyar', is_admin: true }],
  chapters: ${JSON.stringify([[2,'Химический контекст жизни'],[3,'Вода и жизнь'],[5,'Структура и функции макромолекул'],[6,'Обзор клетки'],[7,'Мембраны'],[8,'Введение в метаболизм'],[9,'Клеточное дыхание'],[10,'Фотосинтез'],[12,'Клеточный цикл'],[13,'Мейоз'],[14,'Менделевская генетика'],[28,'Протисты']].map(([id,title])=>({id,title,kind:'chapter'})))},
  attempts: [{ chapter_id: 9, created_at: '2026-12-14T10:00:00Z', user_id: 'u1' }], materials: [], app_settings: [] };
  window.__RPC = { chapter_stats: [2,3,5,6,7,8,9,10,12,13,14,28].map((c,i)=>({chapter_id:c,questions:60,with_answers:i===11?0:55})),
    my_chapter_progress: [{chapter_id:2,mastered:55,answered:70,correct:60},{chapter_id:3,mastered:30,answered:40,correct:31},{chapter_id:9,mastered:22,answered:35,correct:24},{chapter_id:10,mastered:5,answered:9,correct:5}],
    leaderboard_all: [{user_id:'u2',score:300},{user_id:'u1',score:112}], user_streaks:[{user_id:'u1',streak:4,best:9}], my_review_summary:[{due_today:6,in_queue:20}], my_journal_counts:[{status:'new',chapter_id:9,n:3}] };`;
async function shot(b, name, opts, hash, theme, extra) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(t => { if (t) localStorage.setItem('tb_theme', t); }, theme || null);
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: seed + mock, contentType: 'text/javascript' });
    if (u.includes('fonts.g')) return r.continue(); return r.abort(); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.stack.split('\n').slice(0,3).join(' | ')));
  await p.goto('http://tb.test/' + hash); await p.waitForTimeout(1200);
  if (extra) await extra(p);
  await p.screenshot({ path: path.join(out, `rd-${name}.png`), fullPage: false });
  if (errs.length) console.log('ERR', name, errs);
  await ctx.close();
}
(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
  await shot(b, 'phone-home', devices['iPhone 13'], '#home', 'light');
  await shot(b, 'phone-home-dark', devices['iPhone 13'], '#home', 'dark');
  await shot(b, 'phone-more', devices['iPhone 13'], '#tests', 'light', p => p.click('#pmore'));
  await shot(b, 'ipad-home', { ...devices['iPad (gen 7)'] }, '#home', 'light');
  await shot(b, 'ipad-land-tests', { ...devices['iPad (gen 7) landscape'] }, '#tests', 'light');
  await shot(b, 'desk-home-dark', { viewport: { width: 1440, height: 900 } }, '#home', 'dark');
  await b.close();
})();
