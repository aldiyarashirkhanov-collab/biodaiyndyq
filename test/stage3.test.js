// Этап 3 (таймер учёбы) на поддельном Supabase с управляемыми часами: node test/stage3.test.js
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
      db.study_live = db.study_live.filter(l => l.user_id !== 'u1'); return 1; }` : ''} };`;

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
  const phone = devices['iPhone 13'], ipad = devices['iPad (gen 7) landscape'];

  // --- база без stage3.sql ---
  let p = await open(b, phone, '#timer', { tables: false });
  ok(await p.locator('#cps3').count() === 1, 'без таблиц: админ видит «Скопировать SQL»');
  await p.goto('http://tb.test/#home'); await p.clock.runFor(1500);
  ok(await p.locator('.ostudy').count() === 0 && !p.errs.length, 'без таблиц: «Обзор» работает без карточки учёбы ' + p.errs.join(';'));
  await p.context().close();

  // --- секундомер ---
  p = await open(b, phone, '#timer');
  ok(await p.locator('.stchip').count() === 1, 'есть свой предмет «Химия»');
  await p.click('#stadd'); await p.fill('#f_name', 'Биология'); await p.click('.dlg [data-y]'); await p.clock.runFor(1200);
  ok(await p.locator('.stchip.on').textContent() === 'Биология', 'новый предмет добавлен и выбран');
  await p.click('#stgo'); await p.clock.runFor(1200);
  ok(!(await p.locator('#stb').isHidden()), 'значок таймера в шапке');
  ok((await db(p, 'study_live')).length === 1, '«сейчас занимаюсь»: строка live появилась');
  await p.clock.runFor(10 * 60e3);
  ok(/^10:0\d$/.test(await p.locator('.stin b').textContent()), 'через 10 минут: ' + await p.locator('.stin b').textContent());
  await p.screenshot({ path: path.join(out, 's3-phone-running.png') });
  await p.click('#stpz'); await p.clock.runFor(1200);
  ok((await db(p, 'study_live')).length === 0, 'пауза убирает из «сейчас занимаются»');
  await p.clock.runFor(30 * 60e3);
  ok(/^10:0\d$/.test(await p.locator('.stin b').textContent()), 'на паузе время стоит');
  await p.click('#strs'); await p.clock.runFor(5 * 60e3);
  await p.click('#stend'); await yes(p);
  let ss = (await db(p, 'study_sessions')).filter(x => x.id > 1e6);
  ok(ss.length === 1 && Math.abs(ss[0].seconds - 900) <= 3 && ss[0].subject_name === 'Биология' && ss[0].mode === 'stopwatch', 'сохранено ~15 мин по «Биологии»: ' + JSON.stringify(ss.map(x => [x.seconds, x.subject_name])));
  ok(await st(p) === null && await p.locator('#stb').isHidden(), 'после стопа таймер сброшен');
  ok(/15 мин/.test(await p.textContent('.sttoday')), 'сегодня: 15 мин');

  // --- «ты ещё тут?» ---
  await p.click('#stgo'); await p.clock.runFor(2 * 3600e3 + 2000);
  ok(await p.locator('.dlg >> text=Ты ещё тут?').count() === 1, 'через 2 часа: «Ты ещё тут?»');
  await p.click('.dlg [data-y]'); await p.clock.runFor(1200);
  ok((await st(p)).runFrom && !(await st(p)).ask, '«Я здесь» — таймер идёт дальше');
  await p.clock.runFor(2 * 3600e3 + 6 * 60e3);
  const s1 = await st(p);
  ok(!s1.runFrom && Math.abs(s1.acc - 4 * 3600) < 5, 'не ответил 5 минут — пауза, засчитано ровно 4 ч: ' + Math.round(s1.acc));
  await p.locator('.dlg [data-n], .dlg [data-p]').first().click().catch(() => {});
  await p.click('#stend'); await yes(p);
  ss = (await db(p, 'study_sessions')).filter(x => x.id > 1e6);
  ok(ss.length === 2 && Math.abs(ss[1].seconds - 14400) < 5, 'сохранено 4 ч');
  ok(!p.errs.length, 'нет ошибок JS ' + p.errs.join(';'));
  await p.context().close();

  // --- помодоро ---
  p = await open(b, phone, '#timer');
  await p.click('[data-m="pomodoro"]'); await p.click('#stgo'); await p.clock.runFor(1200);
  ok(/помидор/.test(await p.textContent('.stin small')), 'помодоро: обратный отсчёт');
  await p.clock.runFor(25 * 60e3);
  let s2 = await st(p);
  ok(s2.phase === 'break' && Math.abs(s2.acc - 1500) < 2 && await p.locator('#strs').count() === 1, 'после 25 минут — перерыв, засчитано 25:00');
  await p.screenshot({ path: path.join(out, 's3-phone-break.png') });
  await p.clock.runFor(20 * 60e3);
  s2 = await st(p);
  ok(Math.abs(s2.acc - 1500) < 2 && s2.breakDone, 'перерыв не считается, даже если затянулся');
  await p.click('#strs'); await p.clock.runFor(60e3); await p.click('#stend'); await yes(p);
  ss = (await db(p, 'study_sessions')).filter(x => x.id > 1e6);
  ok(ss.length === 1 && Math.abs(ss[0].seconds - 1560) < 4 && ss[0].mode === 'pomodoro', 'помодоро сохранён: ' + ss[0]?.seconds);
  await p.context().close();

  // --- вкладку закрыли на 3 часа ---
  p = await open(b, phone, '#home', { state: { sid: 1, sname: 'Химия', mode: 'stopwatch', started: T0 - 3 * 3600e3, acc: 0, runFrom: T0 - 3 * 3600e3, check: T0 - 3 * 3600e3, ask: null, phase: 'work', pacc: 0, phaseFrom: T0 - 3 * 3600e3 } });
  const s3 = await st(p);
  ok(!s3.runFrom && Math.abs(s3.acc - 7200) < 2, 'вкладка закрыта 3 ч без ответа → засчитано 2 ч, пауза');
  ok(await p.locator('.ostudy').count() === 1, 'карточка «Учёба сегодня» на Обзоре');
  await p.screenshot({ path: path.join(out, 's3-phone-home.png') });
  await p.context().close();

  // --- лимит 6 часов ---
  p = await open(b, phone, '#timer', { state: { sid: 1, sname: 'Химия', mode: 'stopwatch', started: T0 - 6.5 * 3600e3, acc: 0, runFrom: T0 - 6.5 * 3600e3, check: T0 - 60e3, ask: null, phase: 'work', pacc: 0, phaseFrom: T0 - 6.5 * 3600e3 } });
  await p.clock.runFor(1500);
  ss = (await db(p, 'study_sessions')).filter(x => x.id > 1e6);
  ok(ss.length === 1 && ss[0].seconds === 21600 && await st(p) === null, '6 часов — сессия сохранена и закрыта автоматически');
  await p.context().close();

  // --- статистика, рейтинг, iPad тёмная ---
  p = await open(b, ipad, '#timer', { theme: 'dark' });
  ok(/🔥 \d+/.test(await p.textContent('.stfire')), 'серия дней: ' + (await p.textContent('.stfire')).replace(/\s+/g, ' '));
  ok(await p.locator('.hmtab .hm i').count() === 53 * 7, 'календарь 53 недели на iPad');
  await p.screenshot({ path: path.join(out, 's3-ipad-stats-dark.png'), fullPage: true });
  await p.click('[data-t="now"]'); await p.clock.runFor(800);
  ok(await p.locator('.stli').count() === 1 && /Дана/.test(await p.textContent('#sttab')), 'сейчас занимаются: Дана');
  await p.click('[data-t="board"]'); await p.clock.runFor(800);
  ok(await p.locator('.stli.me').count() === 1 && /4,2 ч/.test(await p.textContent('#sttab')), 'рейтинг часов, я подсвечен');
  await p.screenshot({ path: path.join(out, 's3-ipad-board-dark.png') });
  await p.click('#stgoal'); await p.click('.dlg [data-g="180"]'); await yes(p);
  ok((await db(p, 'study_prefs'))[0]?.daily_goal_min === 180 && /цель 3 ч/.test(await p.textContent('.sttoday')), 'цель на день сохранена');
  ok(!p.errs.length, 'нет ошибок JS ' + p.errs.join(';'));
  await p.context().close();

  await b.close();
  console.log(fails ? `FAILED: ${fails}` : 'ALL OK'); process.exit(fails ? 1 : 0);
})();
