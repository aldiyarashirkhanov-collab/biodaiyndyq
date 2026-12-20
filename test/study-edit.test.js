// Исправление засечённого времени таймера: node test/study-edit.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };
const T0 = new Date('2026-12-15T09:00:00+05:00').getTime();

// История: 10 дней подряд по 1–3 часа, кроме 4 дня назад
const hist = [];
for (let d = 1; d <= 40; d++) { if (d === 4 || d > 10 && d % 3) continue;
  const st = new Date(T0 - d * 86400000); hist.push({ id: 500 + d, user_id: 'u1', subject_id: 1, subject_name: 'Биология', mode: 'stopwatch', started_at: st.toISOString(), seconds: 3600 + (d % 3) * 3600 }); }
const seed = (withTables) => `window.DOMPurify = { sanitize: h => h };
window.__DB = { profiles: [{ id: 'u1', display_name: 'Алдияр', username: 'aldiyar', is_admin: true }],
  chapters: [{ id: 9, title: 'Клеточное дыхание', kind: 'chapter' }], questions: [], attempts: [], materials: [], app_settings: []
  ${withTables ? `, study_subjects: [{ id: 1, user_id: 'u1', name: 'Химия', color: '#2f80ed', archived: false }], study_sessions: ${JSON.stringify(hist)}, study_prefs: [], study_live: []` : ''} };
window.__RPC = { chapter_stats: [{ chapter_id: 9, questions: 30, with_answers: 28 }]
  ${withTables ? `, study_now: (a, db) => db.study_live.map(l => ({ ...l, display_name: 'Алдияр' })).concat([{ user_id: 'u2', display_name: 'Дана', subject_name: 'Генетика', started_at: new Date(Date.now() - 3600e3).toISOString() }]),
    study_leaderboard: () => [{ user_id: 'u2', display_name: 'Дана', seconds: 15000 }, { user_id: 'u1', display_name: 'Алдияр', seconds: 9000 }, { user_id: 'u3', display_name: 'Ерлан', seconds: 3000 }],
    finish_study: (a, db) => { if (a.p_seconds < 60 || a.p_seconds > 21600 || new Date(a.p_ended) - new Date(a.p_started) < a.p_seconds * 1000 - 60000) throw new Error('too long');
      const sj = db.study_subjects.find(s => s.id === a.p_subject); db.study_sessions.push({ id: Date.now(), user_id: 'u1', subject_id: sj ? sj.id : null, subject_name: sj ? sj.name : null, mode: a.p_mode, started_at: a.p_started, seconds: a.p_seconds });
      db.study_live = db.study_live.filter(l => l.user_id !== 'u1'); return 1; },
    edit_study: (a, db) => { const x = db.study_sessions.find(s => s.id === a.p_id); if (a.p_seconds < 60) throw new Error('too short'); if (a.p_seconds > x.seconds) throw new Error('too long'); x.seconds = a.p_seconds; return a.p_seconds; }` : ''} };`;

async function open(b, dev, hash, opts = {}) {
  const ctx = await b.newContext(dev);
  await ctx.addInitScript(([t, st]) => { localStorage.setItem('tb_theme', t); if (st) localStorage.setItem('tb_study_u1', JSON.stringify(st)); }, [opts.theme || 'light', opts.state || null]);
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: seed(opts.tables !== false) + mock, contentType: 'text/javascript' });
    return r.abort(); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.clock.install({ time: T0 });
  await p.goto('http://tb.test/' + hash); await p.clock.runFor(1500);
  return p;
}
const db = (p, t) => p.evaluate(t => window.__DB[t], t);
const st = p => p.evaluate(() => JSON.parse(localStorage.getItem('tb_study_u1')));
const yes = async p => { await p.click('.dlg [data-y]'); await p.clock.runFor(800); };

(async () => {
  const b = await chromium.launch();
  const phone = devices['iPhone 13'];
  // 1) забыл выключить: таймер шёл 1 ч 50, сохраняю 1 час
  let p = await open(b, phone, '#timer');
  await p.click('#stgo'); await p.clock.runFor(1200);
  await p.clock.runFor(110 * 60e3);
  await p.click('#stend'); await p.clock.runFor(500);
  ok(await p.locator('#sth').inputValue() === '1' && await p.locator('#stm').inputValue() === '50', 'в окне стопа — 1 ч 50 мин');
  await p.fill('#sth', '1'); await p.fill('#stm', '0'); await p.dispatchEvent('#stm', 'input');
  await p.screenshot({ path: path.join(out, 'study-edit-dlg.png') });
  ok(/будет: 1 ч/.test(await p.locator('#stfn').textContent()), 'подсказка «будет: 1 ч»');
  await p.click('.dlg [data-y]'); await p.clock.runFor(1500);
  let mine = (await db(p, 'study_sessions')).filter(s => s.started_at === new Date(T0 + 1200).toISOString() || s.id > 1e6);
  ok(mine.length === 1 && mine[0].seconds === 3600, 'сохранён ровно 1 час: ' + JSON.stringify(mine.map(s => s.seconds)));
  // 2) увеличить нельзя
  await p.click('[data-ed]'); await p.clock.runFor(300);
  await p.fill('#sth', '3'); await p.click('.dlg [data-y]'); await p.clock.runFor(300);
  ok(await p.locator('.dlg #sth').count() === 1, 'больше исходного — окно не закрылось');
  // 3) «Закончил в» — на 20 минут раньше
  const endVal = await p.locator('#ste').inputValue(); const [h, m] = endVal.split(':').map(Number);
  const t = new Date(2000, 0, 1, h, m - 20); await p.fill('#ste', `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`);
  await p.dispatchEvent('#ste', 'input');
  ok(await p.locator('#sth').inputValue() === '0' && await p.locator('#stm').inputValue() === '40', 'конец на 20 мин раньше → 40 мин');
  await p.click('.dlg [data-y]'); await p.clock.runFor(1500);
  mine = (await db(p, 'study_sessions')).filter(s => s.id > 1e6);
  ok(mine[0].seconds === 2400, 'исправлено на 40 мин: ' + mine[0].seconds);
  // 4) отмена ничего не меняет
  await p.click('#stgo'); await p.clock.runFor(30 * 60e3); await p.click('#stend'); await p.clock.runFor(300); await p.click('.dlg [data-n]'); await p.clock.runFor(300);
  ok(!!(await st(p)), 'отмена — таймер продолжает идти');
  ok(!p.errs.length, 'нет ошибок JS ' + p.errs.join(';'));
  await p.screenshot({ path: path.join(out, 'study-edit.png') });
  await b.close(); console.log(fails ? fails + ' FAIL' : 'ALL OK'); process.exit(fails ? 1 : 0);
})();
