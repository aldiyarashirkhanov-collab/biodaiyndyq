// Блокнот главы (как NotebookLM) в браузере на поддельном Supabase: node test/notebook.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };

const seed = ({ admin = false, notes = false }) => `window.DOMPurify = { sanitize: h => h };
window.__DB = {
  profiles: [{ id: 'u1', display_name: 'Айгерим', username: 'aigerim', is_admin: ${admin}, grade: 7, course: 'botany' }],
  chapters: [{ id: 105, title: 'Корень. Корневые системы', kind: 'chapter', course: 'botany', draft: false },
             { id: 106, title: 'Видоизменения корней', kind: 'chapter', course: 'botany', draft: false }],
  questions: [{ id: 2, chapter_id: 105, num: 1, body: 'Какая корневая система у пшеницы?', options: [{ l: 'A', h: 'мочковатая' }, { l: 'B', h: 'стержневая' }], topic: 'Корень' }],
  answers: [{ question_id: 2, answer: 'A' }], attempts: [], app_settings: [], reports: [], bookmarks: [], materials: [],
  decks: [{ id: 2, title: 'Ботаника 5. Корень', chapter_id: 105, source: 'txt', course: 'botany' }],
  cards: [{ id: 1, deck_id: 2, ord: 1, front: 'Главный корень', back: 'Развивается из зародышевого корешка' },
          { id: 2, deck_id: 2, ord: 2, front: 'Мочковатая система', back: 'Нет главного корня; у злаков' }],
  chapter_notes: ${notes ? `[{ chapter_id: 105, summary: '**Главное:** корень всасывает воду.\\n**Строение**\\n- главный корень\\n- боковые корни', mindmap: { t: 'Корень', c: [{ t: 'Виды корней', c: [{ t: 'главный' }, { t: 'боковые' }] }, { t: 'Системы', c: [{ t: 'стержневая' }, { t: 'мочковатая' }] }] }, podcast: null }]` : '[]'}
};
window.__RPC = { chapter_stats: [{ chapter_id: 105, questions: 1, with_answers: 1 }, { chapter_id: 106, questions: 1, with_answers: 1 }],
  my_reports: [], my_deck_stats: [], material_authors: [], notebook_chapters: [105], my_topic_stats: [], my_chapter_progress: [],
  answerable_questions: (a, db) => db.questions.filter(q => a.p_chapters.includes(q.chapter_id)).map(q => q.id) };
window.__AICALLS = [];
window.__AI = async b => {
  window.__AICALLS.push(b);
  if (b.action === 'notes') return { summary: '**Главное:** корни держат растение и всасывают воду с солями.\\n**Корневые системы**\\n- стержневая\\n- мочковатая', mindmap: { t: 'Корень', c: [{ t: 'Функции', c: [{ t: 'всасывание' }, { t: 'опора' }] }, { t: 'Системы', c: [{ t: 'стержневая' }, { t: 'мочковатая' }] }, { t: 'Зоны', c: [{ t: 'деления' }, { t: 'всасывания', c: [{ t: 'корневые волоски' }] }] }] }, left: 29 };
  if (b.action === 'ask') return { text: 'В параграфе сказано: «корень всасывает воду». **Корневые волоски** увеличивают поверхность.', left: 28 };
  if (b.action === 'podcast') return { lines: [...Array(8)].map((_, i) => ({ s: i % 2 ? 'Тимур' : 'Алия', t: 'Реплика номер ' + (i + 1) + '. Корень — подземный орган.' })), left: 27 };
  if (b.action === 'ping') return { ok: true, key: true };
  throw Object.assign(new Error('unknown'), { status: 400 });
};`;

async function open(b, dev, hash, opts) {
  const ctx = await b.newContext(dev);
  await ctx.addInitScript(() => { localStorage.setItem('tb_theme', 'light'); localStorage.setItem('tb_course', JSON.stringify('botany')); });
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: seed(opts) + mock, contentType: 'text/javascript' });
    if (u.includes('fonts.g')) return r.continue(); return r.abort(); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto('http://tb.test/' + hash); await p.waitForTimeout(1000);
  return p;
}
const go = async (p, h) => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForTimeout(700); };
const tab = async (p, t) => { await p.click(`.nbtabs [data-t="${t}"]`); await p.waitForTimeout(500); };
const view = p => p.locator('#view').innerText();

(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });

  // ---- ученица, конспекта ещё нет ----
  let p = await open(b, devices['iPhone 13'], '#tests', {});
  await p.click('#chg .ch'); await p.waitForTimeout(500);
  ok(await p.locator('.nbgo').count() === 1, 'в окне главы есть кнопка «Блокнот главы»');
  await p.click('.nbgo'); await p.waitForTimeout(800);
  ok(/#nb\?ch=105/.test(p.url()) && /Корень\. Корневые системы/.test(await view(p)), 'блокнот открылся по ссылке #nb?ch=105');
  ok(await p.locator('.ov').count() === 0, 'окно главы закрылось');
  ok(/Конспекта ещё нет/.test(await view(p)), 'конспекта нет — предлагает сделать');
  await p.click('#mk'); await p.waitForTimeout(600);
  let calls = await p.evaluate(() => window.__AICALLS);
  ok(calls.some(c => c.action === 'notes' && c.chapter_id === 105), 'AI вызван: notes по главе 105');
  ok(/Главное:/.test(await view(p)) && /мочковатая/.test(await view(p)), 'конспект показан');
  await p.screenshot({ path: path.join(out, 'nb-summary-phone.png'), fullPage: true });

  await tab(p, 'map');
  ok(await p.locator('.mmb').count() === 3 && /корневые волоски/.test(await view(p)), 'карта понятий: 3 ветви и третий уровень');
  ok(!(await p.evaluate(() => window.__AICALLS)).filter(c => c.action === 'notes')[1], 'карта взята из того же ответа — второго запроса нет');
  await p.screenshot({ path: path.join(out, 'nb-map-phone.png'), fullPage: true });

  await tab(p, 'fc');
  ok(/Главный корень/.test(await view(p)) && /1 \/ 2/.test(await view(p)), 'карточки главы: первая из двух');
  await p.click('#fcx'); await p.waitForTimeout(200);
  ok(/зародышевого корешка/.test(await view(p)), 'карточка переворачивается');
  await p.click('#fcf'); await p.waitForTimeout(200);
  ok(/Мочковатая система/.test(await view(p)) && !/Нет главного корня/.test(await view(p)), 'следующая карточка, снова лицевой стороной');

  await tab(p, 'test');
  ok(/Весь тест — 1 вопрос/.test(await view(p)), 'вкладка «Тест»: кнопка теста главы');

  await tab(p, 'ask');
  await p.click('[data-sg]'); await p.waitForTimeout(600);
  calls = await p.evaluate(() => window.__AICALLS);
  const ask = calls.find(c => c.action === 'ask');
  ok(ask && ask.chapter_id === 105 && ask.messages.length === 1 && ask.messages[0].role === 'user', 'вопрос к параграфу ушёл в AI с chapter_id');
  ok(/Корневые волоски/.test(await p.locator('#chat').innerText()), 'ответ показан в чате');
  await p.screenshot({ path: path.join(out, 'nb-ask-phone.png'), fullPage: true });

  await tab(p, 'pod');
  ok(/Сделать подкаст/.test(await view(p)), 'подкаста нет — предлагает сделать');
  await p.click('#mk'); await p.waitForTimeout(600);
  ok(await p.locator('.podl p').count() === 8 && await p.locator('#pp').count() === 1, 'сценарий подкаста (8 реплик) и плеер');
  await p.screenshot({ path: path.join(out, 'nb-podcast-phone.png'), fullPage: true });

  await go(p, '#tests');
  ok(!(await p.evaluate(() => speechSynthesis.speaking)), 'уход со страницы останавливает чтение');
  ok(!p.errs.length, 'без ошибок JS: ' + p.errs.join('; '));
  await p.context().close();

  // ---- конспект уже есть: AI не вызывается; глава без текста; админ видит «пересоздать» ----
  p = await open(b, { viewport: { width: 1280, height: 900 } }, '#nb?ch=105', { notes: true, admin: true });
  ok(/главный корень/.test(await view(p)), 'готовый конспект берётся из chapter_notes');
  ok(!(await p.evaluate(() => window.__AICALLS)).some(c => c.action === 'notes'), 'готовый конспект — без запроса к AI');
  ok(await p.locator('[data-re="notes"]').count() === 1, 'админ видит «пересоздать»');
  await tab(p, 'map'); await p.screenshot({ path: path.join(out, 'nb-map-desktop.png'), fullPage: true });
  await go(p, '#tests'); await p.click('#chg .ch >> nth=1'); await p.waitForTimeout(500);
  ok(await p.locator('.nbgo').count() === 0, 'у главы без текста учебника нет кнопки блокнота');
  ok(!p.errs.length, 'без ошибок JS (десктоп): ' + p.errs.join('; '));
  await b.close();
  console.log(fails ? `\n${fails} FAIL` : '\nвсё ок'); process.exit(fails ? 1 : 0);
})();
