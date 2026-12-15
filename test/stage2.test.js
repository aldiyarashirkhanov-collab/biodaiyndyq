// Этап 2 на поддельном Supabase: node test/stage2.test.js → ALL OK, скриншоты в test/out/s2-*.png
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };

// 2 главы × 30 вопросов: темы по 10, уровни 1/2/3 по кругу, у каждого 5-го уровня нет; у последних двух нет ответа
const qs = [], words = ['осмос', 'митохондрия', 'фермент'];
for (const ch of [9, 10]) for (let n = 1; n <= 30; n++) qs.push({ id: ch * 100 + n, chapter_id: ch, num: n,
  body: `<p>Вопрос ${n} главы ${ch} про ${words[n % 3]}</p>`, options: [{ l: 'A', h: 'вариант <b>А</b>' }, { l: 'B', h: n === 7 ? 'тургор' : 'вариант Б' }],
  topic: ['Гликолиз', 'Цикл Кребса', 'Цепь переноса'][Math.floor((n - 1) / 10)], level: n % 5 === 0 ? null : (n % 3) + 1, level_ai: null });
const seed = nocol => `window.DOMPurify = { sanitize: h => h };
window.__NOCOL = ${JSON.stringify(nocol || null)};
window.__DB = { profiles: [{ id: 'u1', display_name: 'Алдияр', username: 'aldiyar', is_admin: true }],
  chapters: [{ id: 9, title: 'Клеточное дыхание', kind: 'chapter' }, { id: 10, title: 'Фотосинтез', kind: 'chapter' }],
  questions: ${JSON.stringify(qs)}, attempts: [], materials: [], app_settings: [] };
window.__RPC = { chapter_stats: [{ chapter_id: 9, questions: 30, with_answers: 28 }, { chapter_id: 10, questions: 30, with_answers: 28 }],
  answerable_questions: (a, db) => db.questions.filter(q => a.p_chapters.includes(q.chapter_id) && q.num <= 28).map(q => q.id),
  ${nocol ? '' : `search_questions: (a, db) => db.questions.filter(q => (q.body + JSON.stringify(q.options) + q.topic).toLowerCase().includes(a.p_q.toLowerCase())),`} };`;

async function page(b, dev, hash, nocol, theme) {
  const ctx = await b.newContext(dev);
  await ctx.addInitScript(t => { localStorage.setItem('tb_theme', t); }, theme || 'light');
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: seed(nocol) + mock, contentType: 'text/javascript' });
    return r.abort(); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto('http://tb.test/' + hash); await p.waitForTimeout(900);
  return p;
}
const testState = p => p.evaluate(() => JSON.parse(localStorage.getItem('tb_test_u1')));

(async () => {
  const b = await chromium.launch();
  const phone = devices['iPhone 13'], ipad = devices['iPad (gen 7) landscape'];

  // --- разбор уровней из docx ---
  let p = await page(b, phone, '#home');
  const lv = await p.evaluate(() => parseTestbankHtml(`
    <p>1) Первый вопрос</p><p>A) да</p><p>B) нет</p><p>Ответ: A</p><p>Навык: Применение/Анализ</p>
    <p>2) Второй</p><p>A) да</p><p>B) нет</p><p>Bloom's Taxonomy: Knowledge/Comprehension</p>
    <p>3) Третий</p><p>A) да</p><p>B) нет</p><p>Skill: Synthesis/Evaluation</p>
    <p>4) Четвёртый</p><p>A) да</p><p>B) нет</p><p>Learning Outcome: Analyze the data</p>
    <p>5) Пятый</p><p>A) да</p><p>B) нет</p><p>Таксономия Блума: Знание/Понимание</p><p>Тема: Гликолиз</p>`, document).questions.map(q => [q.num, q.level, q.topic]));
  ok(JSON.stringify(lv.map(x => x[1])) === '[2,1,3,null,1]', 'уровни из Навык/Bloom/Skill: ' + JSON.stringify(lv.map(x => x[1])));
  ok(lv[4][2] === 'Гликолиз', 'тема после строки уровня сохраняется');
  await p.context().close();

  // --- конструктор на телефоне ---
  p = await page(b, phone, '#build');
  ok(await p.locator('#bch .chip').count() === 2, 'конструктор: 2 главы');
  ok(/20 вопросов/.test(await p.textContent('#bcount')), 'по умолчанию 20 вопросов: ' + await p.textContent('#bcount'));
  await p.click('#bch [data-c="9"]');
  ok(await p.locator('#btp .chip').count() === 3, 'темы главы 9 появились');
  await p.click('#btp .chip >> text=Цикл Кребса');
  await p.click('#blv [data-l="3"]');
  const lvlNote = await p.textContent('#lvnote');
  ok(/без уровня/.test(lvlNote), 'подсказка о вопросах без уровня: ' + lvlNote);
  await p.click('#bn [data-n="10"]'); await p.click('#bt [data-t="15"]');
  const cnt = await p.textContent('#bcount');
  await p.screenshot({ path: path.join(out, 's2-phone-build.png') });
  await p.click('#bstart'); await p.waitForTimeout(700);
  let t = await testState(p);
  const want = qs.filter(q => q.chapter_id === 9 && q.topic === 'Цикл Кребса' && q.level === 3 && q.num <= 28);
  ok(t && t.qs.length === want.length && t.qs.every(q => q.chapter_id === 9 && q.level === 3), `тест собран по фильтрам: ${t?.qs.length} из ${want.length} (${cnt})`);
  ok(t.mode === 'exam' && t.limitSec === 900 && /сложные/.test(t.title), 'с таймером → режим олимпиады, 15 мин: ' + t.title);
  ok(await p.locator('.qhead .lvl.l3').count() === 1, 'значок «Сложный» у вопроса');
  await p.screenshot({ path: path.join(out, 's2-phone-test.png') });
  ok(!p.errs.length, 'нет ошибок JS ' + p.errs.join('; '));
  await p.context().close();

  // --- поиск ---
  p = await page(b, phone, '#search?q=' + encodeURIComponent('осмос'));
  await p.waitForTimeout(500);
  const found = await p.locator('.sri').count();
  ok(found === 20, 'поиск «осмос»: ' + found);
  ok(await p.locator('.sri mark').first().textContent() === 'осмос', 'подсветка найденного слова');
  await p.click('.sri .srh'); ok(await p.locator('.srx [data-solve]').count() === 1, 'раскрытый вопрос: кнопка «Решить»');
  await p.screenshot({ path: path.join(out, 's2-phone-search.png') });
  await p.fill('#sq', 'тургор'); await p.waitForTimeout(700);
  ok(await p.locator('.sri').count() === 2 && /B\)/.test(await p.textContent('.sri')), 'поиск по варианту ответа');
  await p.fill('#sq', 'фотосинт'); await p.waitForTimeout(700);
  ok(await p.locator('.srch').count() === 1, 'поиск находит главу по названию');
  await p.fill('#sq', 'осмос'); await p.waitForTimeout(700);
  await p.click('#sall'); await p.waitForTimeout(700);
  t = await testState(p);
  ok(t && t.qs.length === 18 && t.mode === 'mix', 'решить найденные: только с ответами (' + t?.qs.length + ')');
  ok(!p.errs.length, 'нет ошибок JS ' + p.errs.join('; '));
  await p.context().close();

  // --- база без stage2.sql ---
  p = await page(b, phone, '#build', ['level', 'level_ai']);
  const ln = await p.textContent('#lvnote'); ok(/админ обновит базу/.test(ln), 'без колонок: уровни выключены: ' + ln);
  await p.click('#bstart'); await p.waitForTimeout(700); t = await testState(p);
  ok(t && t.qs.length === 20 && t.mode === 'mix', 'без колонок: тест всё равно собирается');
  await p.goto('http://tb.test/#search?q=' + encodeURIComponent('осмос')); await p.waitForTimeout(900);
  ok(await p.locator('.sri').count() === 20 && await p.locator('.note').count() === 1, 'без search_questions: простой поиск и подсказка админу');
  await p.goto('http://tb.test/#admin'); await p.waitForTimeout(900);
  ok(await p.locator('#cps2').count() === 1, 'админка: карточка обновления базы');
  ok(!p.errs.filter(e => !/length/.test(e)).length, 'нет ошибок JS ' + p.errs.join('; '));
  await p.context().close();

  // --- iPad, тёмная тема ---
  p = await page(b, ipad, '#build', null, 'dark');
  await p.click('#bch [data-c="9"]'); await p.click('#bch [data-c="10"]');
  await p.screenshot({ path: path.join(out, 's2-ipad-build-dark.png') });
  await p.goto('http://tb.test/#admin'); await p.waitForTimeout(900);
  ok(await p.locator('#lvf').count() === 1, 'админка после обновления: загрузка уровней');
  await p.goto('http://tb.test/#search?q=' + encodeURIComponent('митохондрия')); await p.waitForTimeout(900);
  await p.screenshot({ path: path.join(out, 's2-ipad-search-dark.png') });
  await p.context().close();

  await b.close();
  console.log(fails ? `FAILED: ${fails}` : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
