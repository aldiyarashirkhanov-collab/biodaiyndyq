// Этап 4 (AI) в браузере на поддельном Supabase и поддельной функции «ai»: node test/stage4.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };

const qs = [];
for (let n = 1; n <= 6; n++) qs.push({ id: 900 + n, chapter_id: 9, num: n, body: `<p>Где идёт этап ${n} клеточного дыхания?</p>`, options: [{ l: 'A', h: 'в ядре' }, { l: 'B', h: 'в цитоплазме' }, { l: 'C', h: 'в митохондриях' }, { l: 'D', h: 'в лизосомах' }], topic: 'Гликолиз', level: (n % 3) + 1 });
const seed = (aiOn, admin = true) => `window.DOMPurify = { sanitize: h => h };
window.__DB = { profiles: [{ id: 'u1', display_name: 'Алдияр', username: 'aldiyar', is_admin: ${admin} }],
  chapters: [{ id: 9, title: 'Клеточное дыхание', kind: 'chapter' }], questions: ${JSON.stringify(qs)}, attempts: [], materials: [], app_settings: [], ai_usage: [{ user_id: 'u1', day: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' }), used: 4 }] };
window.__RPC = { chapter_stats: [{ chapter_id: 9, questions: 6, with_answers: 6 }],
  answerable_questions: (a, db) => db.questions.filter(q => a.p_chapters.includes(q.chapter_id)).map(q => q.id),
  submit_attempt: a => { const key = {}; Object.keys(a.p_answers).forEach(id => key[id] = 'B'); return { key, correct: Object.values(a.p_answers).filter(x => x === 'B').length, total: Object.keys(a.p_answers).length }; },
  my_journal: () => [{ question_id: 901, chapter_id: 9, num: 1, body: '<p>Где идёт гликолиз?</p>', options: [{ l: 'A', h: 'в ядре' }, { l: 'B', h: 'в цитоплазме' }], answer: 'B', my_answer: 'A', status: 'new', times_wrong: 2, note: '' }],
  my_journal_counts: [{ status: 'new', chapter_id: 9, n: 1 }] };
window.__AICALLS = [];
${aiOn ? `window.__AI = async b => { window.__AICALLS.push(b);
  if (b.action === 'ping') return { ok: true, key: true, limit: 30 };
  if (window.__AI429) { const e = new Error('На сегодня лимит AI исчерпан (30 новых запросов).'); e.status = 429; throw e; }
  if (b.action === 'explain') return { text: '**Гликолиз** идёт в цитоплазме.\\n- шаг 1\\n- шаг 2\\nЗапомни: <img src=x onerror="window.__XSS=1">', left: 25 };
  if (b.action === 'logic') return { text: '**Где мысль свернула не туда:** спутал ядро и цитоплазму. <img src=x onerror="window.__XSS=1">', left: 20 };
  if (b.action === 'hint') return { text: 'Подумай, где нет мембран.', left: 24 };
  if (b.action === 'similar') return { items: [0,1,2,3,4].map(i => ({ q: 'Похожий вопрос ' + (i + 1), options: ['a', 'b', 'c', 'd'], answer: 1, why: 'Потому что b.' })), left: 23 };
  if (b.action === 'advice') return { text: 'Повтори **главу 9**: точность 40%.', left: 22 };
  if (b.action === 'chat') return { text: 'Ответ про: ' + b.messages.at(-1).text + (b.chapter_id ? ' (гл. ' + b.chapter_id + ')' : ''), left: 21 };
  if (b.action === 'levels') return { done: 6, left: 0 };
};` : ''}`;

async function open(b, dev, hash, opts = {}) {
  const ctx = await b.newContext(dev);
  await ctx.addInitScript(t => { localStorage.setItem('tb_theme', t); }, opts.theme || 'light');
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: seed(opts.ai !== false, opts.admin !== false) + mock, contentType: 'text/javascript' });
    return r.abort(); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto('http://tb.test/' + hash); await p.waitForTimeout(900);
  return p;
}
const calls = p => p.evaluate(() => window.__AICALLS);

(async () => {
  const b = await chromium.launch();
  const phone = devices['iPhone 13'], ipad = devices['iPad (gen 7) landscape'];

  // --- не подключено ---
  let p = await open(b, phone, '#ai', { ai: false });
  ok(await p.locator('.aiset').count() === 0 && /AI сейчас не отвечает/.test(await p.textContent('#view')), 'админ: короткое сообщение без инструкции подключения');
  await p.screenshot({ path: path.join(out, 's4-phone-setup.png'), fullPage: true });
  await p.context().close();
  p = await open(b, phone, '#ai', { ai: false, admin: false });
  ok(await p.locator('.aiset').count() === 0 && /админ скоро его включит/.test(await p.textContent('#view')), 'ученик: «AI пока не подключён»');
  await p.context().close();

  // --- страница AI и чат ---
  p = await open(b, phone, '#ai', { admin: false });
  ok(await p.locator('.aiset').count() === 0, 'подключено: инструкции нет');
  ok(/осталось 26 из 30/.test(await p.textContent('[data-ai-left]')), 'лимит: ' + await p.textContent('[data-ai-left]'));
  await p.selectOption('#aich', '9');
  await p.click('[data-sg]'); await p.waitForTimeout(300);
  ok(await p.locator('.msg.user').count() === 1 && /Ответ про: Объясни гликолиз.*\(гл\. 9\)/.test(await p.textContent('.msg.model')), 'чат: вопрос и ответ с главой');
  await p.fill('#chatq', 'А где он идёт?'); await p.click('#chats'); await p.waitForTimeout(300);
  const last = (await calls(p)).at(-1);
  ok(last.messages.length === 3 && last.chapter_id === 9, 'чат: история уходит целиком (3 сообщения)');
  ok(/осталось 21 из 30/.test(await p.textContent('[data-ai-left]')), 'лимит обновился после ответа');
  await p.click('#advgo'); await p.waitForTimeout(300);
  ok(/главу 9/.test(await p.textContent('#advbox')), 'совет по ошибкам на странице AI');
  await p.screenshot({ path: path.join(out, 's4-phone-chat.png'), fullPage: true });
  await p.goto('http://tb.test/#home'); await p.waitForTimeout(600); await p.goto('http://tb.test/#ai'); await p.waitForTimeout(800);
  ok(await p.locator('.msg').count() === 4, 'чат сохраняется при переходах (до перезагрузки)');
  await p.reload(); await p.waitForTimeout(900);
  ok(await p.locator('.msg').count() === 0, 'после перезагрузки чат пустой');
  ok(!p.errs.length, 'нет ошибок JS ' + p.errs.join(';'));
  await p.context().close();

  // --- тест: подсказка, разбор, объяснение, 5 похожих, совет ---
  p = await open(b, phone, '#build', { admin: false });
  await p.click('#bstart'); await p.waitForTimeout(700);
  ok(await p.locator('#hint').count() === 1, 'в тесте без таймера есть «Подсказка AI»');
  await p.click('#hint'); await p.waitForTimeout(300);
  ok(/где нет мембран/.test(await p.textContent('.qhint')), 'подсказка показана');
  for (let i = 0; i < 6; i++) { await p.locator('.opt').nth(i % 2 ? 1 : 0).click(); await p.waitForTimeout(260); }
  await p.click('#fin2').catch(() => p.click('#fin')); await p.waitForTimeout(300);
  if (await p.locator('.dlg [data-y]').count()) await p.click('.dlg [data-y]');
  await p.waitForTimeout(800);
  ok(await p.locator('.rv [data-aix]').count() === 6, 'в разборе у каждого вопроса «Объясни»');
  const firstWrong = p.locator('.rv').filter({ has: p.locator('.tag.bad') }).first();
  await firstWrong.locator('[data-aix]').click(); await p.waitForTimeout(300);
  const box = firstWrong.locator('.aiout');
  // сначала спрашивает логику
  ok(/Какой была твоя логика, когда ты отмечал ответ A/.test(await box.textContent()) && !(await calls(p)).some(c => ['explain', 'logic'].includes(c.action)), 'разбор: сначала вопрос о логике, AI ещё не вызван');
  await box.locator('[data-lg]').click();
  ok(/Сначала напиши или скажи/.test(await box.textContent()) && !(await calls(p)).some(c => c.action === 'logic'), 'пустая логика не отправляется');
  // голос: повтор кусков как на Android, поздние слова после «Стоп», ошибка доступа
  await p.evaluate(() => { window.SpeechRecognition = class { constructor() { window.__rec = this; } start() { this.on = true; } stop() { this.on = false; } };
    window.__say = (...t) => window.__rec.onresult({ results: t.map(x => [{ transcript: x }]) }); });
  await box.locator('textarea').fill('Сначала');
  await box.locator('[data-lv]').click();
  ok(/Стоп/.test(await box.locator('[data-lv]').textContent()), 'голос: кнопка показывает запись');
  await p.evaluate(() => window.__say('я думал', 'я думал что в ядре'));
  ok(await box.locator('textarea').inputValue() === 'Сначала я думал что в ядре', 'голос: текст дописан без повторов');
  await p.screenshot({ path: path.join(out, 's4-phone-logic-rec.png') });
  await box.locator('[data-lv]').click(); await p.evaluate(() => window.__say('я думал что в ядре', 'там ДНК'));
  ok(await box.locator('textarea').inputValue() === 'Сначала я думал что в ядре там ДНК' && !(await p.evaluate(() => window.__rec.on)), 'голос: стоп, последние слова не потеряны');
  await box.locator('textarea').press('End'); await box.locator('textarea').pressSequentially('!'); await p.evaluate(() => window.__say('затёрли'));
  ok(/ДНК!$/.test(await box.locator('textarea').inputValue()), 'голос не затирает ручную правку');
  await box.locator('[data-lv]').click(); await p.evaluate(() => window.__rec.onerror({ error: 'not-allowed' }));
  ok(/Нет доступа к микрофону/.test(await box.textContent()) && /Сказать голосом/.test(await box.locator('[data-lv]').textContent()), 'голос: понятная ошибка доступа');
  await box.locator('[data-lg]').click(); await p.waitForTimeout(300);
  const lg = (await calls(p)).find(c => c.action === 'logic');
  ok(lg.chosen === 'A' && lg.why === 'Сначала я думал что в ядре там ДНК!' && /спутал ядро/.test(await box.textContent()), 'логика ушла в AI, разбор показан');
  await p.screenshot({ path: path.join(out, 's4-phone-logic.png') });
  await p.click('[data-f="1"]'); await p.click('[data-f="0"]');
  ok(/спутал ядро/.test(await box.textContent()) && /ДНК!$/.test(await box.locator('textarea').inputValue()), 'логика и разбор не пропадают при переключении');
  await box.locator('[data-lx]').click(); await p.waitForTimeout(300);
  ok(await box.locator('.aitxt b').first().textContent() === 'Гликолиз' && await box.locator('li').count() === 2, 'объяснение с разметкой (жирный, список)');
  ok(await box.locator('img').count() === 0 && !(await p.evaluate(() => window.__XSS)), 'HTML из ответа AI не выполняется');
  const ex = (await calls(p)).find(c => c.action === 'explain');
  ok(ex.chosen === 'A' && typeof ex.question_id === 'number', 'в функцию ушли id вопроса и выбранный вариант: ' + ex.chosen);
  await firstWrong.locator('[data-ais]').click(); await p.waitForTimeout(300);
  ok(await box.locator('.simq').count() === 5, '5 похожих вопросов');
  await box.locator('.simq').first().locator('.opt').first().click();
  ok(await box.locator('.simq').first().locator('.opt.ok').count() === 1 && /верно 0 из 1/.test(await box.locator('[data-score]').textContent()), 'похожие: проверка ответа и счёт');
  await p.screenshot({ path: path.join(out, 's4-phone-result.png') });
  await p.click('[data-f="1"]'); await p.waitForTimeout(200);
  await p.click('[data-f="0"]'); await p.waitForTimeout(200);
  ok(await p.locator('.rv .aiout .aitxt').count() >= 1, 'объяснение не пропадает при переключении «Все/Ошибки»');
  await p.click('#radv'); await p.waitForTimeout(300);
  ok(/главу 9/.test(await p.textContent('#adv')), 'совет по ошибкам после теста');
  ok(!p.errs.length, 'нет ошибок JS ' + p.errs.join(';'));
  await p.context().close();

  // --- олимпиадный режим: без подсказок ---
  p = await open(b, phone, '#build', { admin: false });
  await p.click('#bt [data-t="15"]'); await p.click('#bstart'); await p.waitForTimeout(700);
  ok(await p.locator('#hint').count() === 0, 'с таймером (режим олимпиады) подсказок нет');
  await p.context().close();

  // --- вопрос без ответа: логику спрашиваем тоже ---
  p = await open(b, phone, '#journal', { admin: false });
  await p.evaluate(() => { document.querySelector('.jc [data-aix]').dataset.ch = ''; });
  await p.click('.jc [data-aix]');
  ok(/Какой была твоя логика в этом вопросе/.test(await p.textContent('.jc .lgc')) && !(await calls(p)).length, 'без ответа: сначала вопрос о логике');
  await p.fill('.jc .lgc textarea', 'не хватило времени'); await p.click('.jc [data-lg]'); await p.waitForTimeout(300);
  ok((await calls(p)).at(-1).action === 'logic' && /спутал ядро/.test(await p.textContent('.jc .aiout')), 'без ответа: разбор показан');
  await p.locator('.jc .lgc').scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(out, 's4-phone-blank.png') });
  await p.context().close();

  // --- журнал ошибок и лимит ---
  p = await open(b, ipad, '#journal', { admin: false, theme: 'dark' });
  ok(await p.locator('.jc [data-aix]').count() === 1 && await p.locator('#jadv').count() === 1, 'журнал: «Объясни» и «Совет AI»');
  await p.evaluate(() => { window.__AI429 = true; });
  await p.click('.jc [data-aix]'); await p.fill('.jc .lgc textarea', 'думал, что в ядре'); await p.click('.jc [data-lg]'); await p.waitForTimeout(300);
  ok(/лимит AI исчерпан/.test(await p.textContent('.jc .aiout')), 'ошибка лимита показана понятно');
  await p.evaluate(() => { window.__AI429 = false; });
  await p.click('#jadv'); await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(out, 's4-ipad-journal-dark.png') });
  await p.context().close();

  // --- админ: уровни через AI ---
  p = await open(b, phone, '#admin');
  await p.click('#lvai'); await p.waitForTimeout(500);
  ok(/AI оценил 6 вопросов/.test(await p.textContent('#lvailog')), 'админ: уровни через AI');
  await p.context().close();

  await b.close();
  console.log(fails ? `FAILED: ${fails}` : 'ALL OK'); process.exit(fails ? 1 : 0);
})();
