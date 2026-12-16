// Ответы на жалобы (этап 5) в браузере на поддельном Supabase: node test/stage5.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };

const qs = [1, 2, 3].map(n => ({ id: 200 + n, chapter_id: 2, num: n, body: `<p>Вопрос ${n} про химический контекст жизни</p>`, options: [{ l: 'A', h: 'атом' }, { l: 'B', h: 'ион' }, { l: 'C', h: 'молекула' }], topic: 'Атомы' }));
const T = '2026-12-15T09:00:00Z';
const seed = (admin, old) => `window.DOMPurify = { sanitize: h => h };
window.__DB = { profiles: [{ id: 'u1', display_name: 'Алдияр', username: 'aldiyar', is_admin: ${admin} }, { id: 'u2', display_name: 'Дана' }, { id: 'u3', display_name: 'Тимур' }],
  chapters: [{ id: 2, title: 'Химический контекст жизни', kind: 'chapter' }], questions: ${JSON.stringify(qs)}, answers: [{ question_id: 201, answer: 'A' }, { question_id: 202, answer: 'C' }],
  attempts: [], materials: [], app_settings: [],
  reports: ${admin
    ? `[{ id: 11, user_id: 'u2', question_id: 201, message: 'Правильный ответ B, а не A', status: 'open', created_at: '${T}' }, { id: 12, user_id: 'u3', question_id: 202, message: 'Не видно картинки', status: 'open', created_at: '${T}' }]`
    : `[{ id: 21, user_id: 'u1', question_id: 201, message: 'Ответ должен быть B', status: 'done', created_at: '${T}', reply: 'Спасибо! Исправил ✅', replied_at: '${T}', reply_seen_at: null }, { id: 22, user_id: 'u1', question_id: 203, message: 'Опечатка в варианте C', status: 'open', created_at: '${T}' }]`} };
window.__NOCOL = ${old ? "['reply']" : 'null'};
window.__RPCLOG = [];
window.__RPC = { chapter_stats: [{ chapter_id: 2, questions: 3, with_answers: 3 }],
  ${old ? '' : `my_reports: (a, db) => db.reports.filter(r => r.user_id === 'u1').map(r => ({ ...r, id: String(r.id), seen: !!r.reply_seen_at })),
  my_reports_seen: (a, db) => { window.__RPCLOG.push('seen'); db.reports.forEach(r => { if (r.user_id === 'u1' && r.reply) r.reply_seen_at = 'now'; }); return null; },
  report_reply: (a, db) => { window.__RPCLOG.push(a); const r = db.reports.find(x => String(x.id) === a.p_id); if (a.p_reply) { r.reply = a.p_reply; r.replied_at = '${T}'; r.reply_seen_at = null; } r.status = a.p_close ? 'done' : 'open'; return null; },`} };`;

async function open(b, dev, hash, admin, old = false) {
  const ctx = await b.newContext(dev);
  await ctx.addInitScript(() => localStorage.setItem('tb_theme', 'light'));
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: seed(admin, old) + mock, contentType: 'text/javascript' });
    if (u.includes('fonts.g')) return r.continue(); return r.abort(); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto('http://tb.test/' + hash); await p.waitForTimeout(1000);
  return p;
}
const vis = async (p, sel) => (await p.locator(sel).count()) && await p.locator(sel).first().isVisible();

(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
  const phone = devices['iPhone 13'], ipad = devices['iPad (gen 7)'];

  // --- ученик: новый ответ ---
  let p = await open(b, phone, '#home', false);
  ok(await vis(p, '#orep') && /Админ ответил на твоё сообщение/.test(await p.textContent('#orep')), 'обзор: плашка «Админ ответил»');
  ok((await p.textContent('#pmore [data-nb="more"]')).trim() === '1' && await vis(p, '#pmore [data-nb="more"]'), 'телефон: значок 1 на «Ещё»');
  await p.screenshot({ path: path.join(out, 's5-phone-home.png') });
  await p.click('#orep'); await p.waitForTimeout(500);
  ok(/Спасибо! Исправил ✅/.test(await p.textContent('.dlg')) && /Ответ должен быть B/.test(await p.textContent('.dlg')), 'окно: ответ админа и моё сообщение');
  await p.screenshot({ path: path.join(out, 's5-phone-reply.png') });
  ok((await p.evaluate(() => window.__RPCLOG)).includes('seen'), 'ответ отмечен прочитанным');
  ok(!(await vis(p, '#pmore [data-nb="more"]')) && !(await p.locator('#orep').count()), 'значок и плашка исчезли');
  ok(!p.errs.length, 'без ошибок JS ученика: ' + p.errs.join('; '));
  await p.context().close();

  p = await open(b, ipad, '#profile', false);
  ok(await vis(p, '.rail [data-nb="profile"]') || (await p.evaluate(() => window.__RPCLOG)).includes('seen'), 'iPad: значок на «Профиле» или уже прочитано');
  await p.waitForTimeout(500);
  const mr = await p.textContent('#myreps');
  ok(/Мои сообщения об ошибках/.test(mr) && /Спасибо! Исправил/.test(mr) && /на рассмотрении/.test(mr) && /решено/.test(mr), 'профиль: список сообщений со статусами');
  ok(!(await vis(p, '.rail [data-nb="profile"]')), 'профиль: значок погас после просмотра');
  await p.context().close();

  // --- админ: ответить на жалобы ---
  p = await open(b, ipad, '#admin', true);
  await p.waitForTimeout(500);
  ok((await p.textContent('.rail [data-nb="admin"]')).trim() === '2', 'iPad: значок 2 на «Админе»');
  ok(/Открытые · 2/.test(await p.textContent('.rptab')), 'вкладка «Открытые · 2»');
  await p.click('#rpl [data-ans="12"][data-close=""]'); await p.waitForTimeout(300);
  ok(!(await p.evaluate(() => window.__RPCLOG)).length, 'пустой ответ «не закрывая» не отправляется');
  await p.click('#rpl [data-tpl="11"][data-i="0"]');
  ok(await p.inputValue('#ra11') === 'Спасибо! Исправил ✅', 'шаблон вставился');
  await p.fill('#ra11', 'Спасибо! Исправил на B ✅');
  await p.screenshot({ path: path.join(out, 's5-ipad-admin.png'), fullPage: false });
  await p.click('#rpl [data-ans="11"][data-close="1"]'); await p.waitForTimeout(600);
  let log = await p.evaluate(() => window.__RPCLOG);
  ok(log[0]?.p_id === '11' && log[0]?.p_reply === 'Спасибо! Исправил на B ✅' && log[0]?.p_close === true, 'report_reply с текстом и закрытием');
  ok(/Открытые · 1/.test(await p.textContent('.rptab')) && (await p.textContent('.rail [data-nb="admin"]')).trim() === '1', 'осталась 1 открытая, значок 1');
  await p.fill('#ra12', 'Проверю картинку вечером'); await p.click('#rpl [data-ans="12"][data-close=""]'); await p.waitForTimeout(600);
  ok(/Твой ответ/.test(await p.textContent('#rpl')) && /ещё не прочитан/.test(await p.textContent('#rpl')), 'ответ без закрытия виден в открытых');
  await p.click('[data-rt="done"]'); await p.waitForTimeout(600);
  ok(/Спасибо! Исправил на B/.test(await p.textContent('#rpl')) && await p.locator('#rpl [data-ans="11"][data-close=""]').count() === 1, 'закрытые: ответ и «Открыть снова»');
  await p.click('#rpl [data-ans="11"][data-close=""]'); await p.waitForTimeout(600);
  log = await p.evaluate(() => window.__RPCLOG);
  ok(log.at(-1).p_close === false && log.at(-1).p_reply === '', '«Открыть снова» без текста');
  await p.click('[data-rt="open"]'); await p.waitForTimeout(600);
  ok(/Открытые · 2/.test(await p.textContent('.rptab')), 'жалоба вернулась в открытые');
  await p.click('#rpl [data-rdel="12"]'); await p.waitForTimeout(300);
  ok(await vis(p, '.dlg') && /Удалить жалобу/.test(await p.textContent('.dlg')), 'удаление спрашивает подтверждение');
  await p.click('.dlg [data-n]');
  ok(!p.errs.length, 'без ошибок JS админа: ' + p.errs.join('; '));
  await p.context().close();

  // --- база без stage5.sql ---
  p = await open(b, phone, '#admin', true, true);
  await p.waitForTimeout(500);
  ok(/stage5\.sql/.test(await p.textContent('#rpl')) && await p.locator('#rpl [data-done]').count() === 2, 'старая база: подсказка про stage5.sql и кнопка «Решено»');
  await p.click('#rpl [data-done="11"]'); await p.waitForTimeout(500);
  ok(/Открытые · 1/.test(await p.textContent('.rptab')), 'старая база: «Решено» закрывает');
  await p.goto('http://tb.test/#home'); await p.waitForTimeout(800);
  ok(!(await p.locator('#orep').count()) && !p.errs.length, 'старая база: обзор без плашки и ошибок ' + p.errs.join('; '));
  await p.context().close();

  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
})();
