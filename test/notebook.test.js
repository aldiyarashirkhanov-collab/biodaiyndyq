// Ноутбук AI (как NotebookLM) в браузере на поддельном Supabase: node test/notebook.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };

const MAP = { t: 'Корень', c: [{ t: 'Функции', c: [{ t: 'всасывание', c: [{ t: 'корневые волоски' }] }, { t: 'опора' }] }, { t: 'Системы', c: [{ t: 'стержневая' }, { t: 'мочковатая' }] }, { t: 'Зоны корня', c: [{ t: 'деления' }, { t: 'роста' }] }] };
const seed = ({ admin = false, notes = false }) => `window.DOMPurify = { sanitize: h => h };
window.__DB = {
  profiles: [{ id: 'u1', display_name: 'Айгерим', username: 'aigerim', is_admin: ${admin}, grade: 7, course: 'botany' }],
  chapters: [{ id: 105, title: 'Корень. Корневые системы', kind: 'chapter', course: 'botany', draft: false },
             { id: 106, title: 'Видоизменения корней', kind: 'chapter', course: 'botany', draft: false },
             { id: 107, title: 'Побег', kind: 'chapter', course: 'botany', draft: false },
             { id: 333, title: 'Органы пищеварения', kind: 'chapter', course: 'anatomy', draft: false }],
  questions: [{ id: 2, chapter_id: 105, num: 1, body: 'Какая корневая система у пшеницы?', options: [{ l: 'A', h: 'мочковатая' }, { l: 'B', h: 'стержневая' }], topic: 'Корень' }],
  answers: [{ question_id: 2, answer: 'A' }], attempts: [], app_settings: [], reports: [], bookmarks: [], materials: [],
  decks: [{ id: 2, title: 'Ботаника 5. Корень', chapter_id: 105, source: 'txt', course: 'botany' }],
  cards: [{ id: 1, deck_id: 2, ord: 1, front: 'Главный корень', back: 'Развивается из зародышевого корешка' },
          { id: 2, deck_id: 2, ord: 2, front: 'Мочковатая система', back: 'Нет главного корня; у злаков' }],
  chapter_notes: ${notes ? `[{ chapter_id: 105, summary: '**Главное:** корень всасывает воду.\\n**Строение**\\n- главный корень\\n- боковые корни', mindmap: ${JSON.stringify(MAP)}, podcast: null, video: null, reports: { brief: '**Суть:** корень — подземный орган.' } }]` : '[]'}
};
window.__RPC = { chapter_stats: [{ chapter_id: 105, questions: 1, with_answers: 1 }, { chapter_id: 106, questions: 1, with_answers: 1 }],
  my_reports: [], my_deck_stats: [], material_authors: [], notebook_chapters: [105, 106, 107, 333], my_topic_stats: [], my_chapter_progress: [],
  answerable_questions: (a, db) => db.questions.filter(q => a.p_chapters.includes(q.chapter_id)).map(q => q.id) };
window.__AICALLS = [];
window.__AI = async b => {
  window.__AICALLS.push(b);
  await new Promise(r => setTimeout(r, 150));
  if (b.action === 'notes') return { summary: '**Главное:** корни держат растение и всасывают воду с солями.\\n**Корневые системы**\\n- стержневая\\n- мочковатая', mindmap: ${JSON.stringify(MAP)}, left: 29 };
  if (b.action === 'ask') return { text: 'В параграфе сказано: «корень всасывает воду» [1]. **Корневые волоски** увеличивают поверхность [1, 2].', left: 28 };
  if (b.action === 'podcast') return { lines: [...Array(8)].map((_, i) => ({ s: i % 2 ? 'Тимур' : 'Алия', t: 'Реплика номер ' + (i + 1) + ' (' + b.format + '). Корень — подземный орган.' })), left: 27 };
  if (b.action === 'video') return { title: 'Корень за три минуты', slides: [['🌱', 'Зачем растению корень'], ['💧', 'Всасывание воды'], ['🌾', 'Корневые системы'], ['🔬', 'Зоны корня'], ['⭐', 'Главное']].map(([e, t], i) => ({ emoji: e, title: t, points: ['Тезис один', 'Тезис два', 'Тезис три'], say: 'Первое предложение слайда ' + (i + 1) + '. Второе предложение. Третье.' })), left: 26 };
  if (b.action === 'report') return { text: b.kind === 'custom' ? '**Свой отчёт:** ' + b.prompt : '**Вопросы с короткими ответами:**\\n1. Что делает корень?\\n- Ответ: всасывает воду.', left: 25 };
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
const view = p => p.locator('#view').innerText();
const calls = p => p.evaluate(() => window.__AICALLS);
const pane = async (p, k) => { await p.click(`.nbkm [data-pane="${k}"]`); await p.waitForTimeout(250); };
const tile = async (p, k, wait = 700) => { await p.click(`[data-st="${k}"]`); await p.waitForTimeout(wait); };

(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });

  // ---- ученица на телефоне: из окна главы в Ноутбук ----
  let p = await open(b, devices['iPhone 13'], '#tests', {});
  await p.click('#chg .ch'); await p.waitForTimeout(500);
  ok(await p.locator('.nbgo').count() === 1, 'в окне главы есть кнопка «Ноутбук AI»');
  await p.click('.nbgo'); await p.waitForTimeout(900);
  ok(/#nbk\?ch=105/.test(p.url()) && /Ноутбук AI/.test(await view(p)), 'Ноутбук открылся по ссылке #nbk?ch=105');
  ok(await p.locator('.nbkm [data-pane="studio"].on').count() === 1, 'с главы открывается сразу «Студия»');
  ok(await p.locator('[data-st]').count() === 7, 'в студии 7 инструментов');
  await p.screenshot({ path: path.join(out, 'nbk-studio-phone.png'), fullPage: true });

  // карта понятий: генерация, раскрытие, вопрос в чат по понятию
  await tile(p, 'map');
  let c = await calls(p);
  ok(c.some(x => x.action === 'notes' && JSON.stringify(x.chapter_ids) === '[105]'), 'карта: AI вызван по источнику [105]');
  ok(await p.locator('.nbkm [data-pane="chat"].on').count() === 1 && await p.locator('.mt .mn').count() === 1 + 3 + 6 + 1, 'карта показана во вкладке посередине');
  ok(!(await p.locator('text=корневые волоски').isVisible()), 'ветви сначала свёрнуты');
  await p.click('[data-all="1"]'); await p.waitForTimeout(200);
  ok(await p.locator('text=корневые волоски').isVisible(), '«Раскрыть всё» показывает 4-й уровень');
  await p.screenshot({ path: path.join(out, 'nbk-map-phone.png'), fullPage: true });
  await p.click('.mn >> text=мочковатая'); await p.waitForTimeout(600);
  c = await calls(p);
  const ask = c.find(x => x.action === 'ask');
  ok(ask && /мочковатая/.test(ask.messages[0].text) && /Системы/.test(ask.messages[0].text), 'нажатие на понятие — вопрос в чат с контекстом ветви');
  ok(await p.locator('.cite').count() === 2 && /Корневые волоски/.test(await p.locator('#chat').innerText()), 'ответ в чате с цитатами-ссылками [1]');
  await p.click('[data-nt="1"]'); await p.waitForTimeout(200);
  ok(await p.locator('.nbkn').count() === 1, 'ответ сохранён в заметки');
  await p.screenshot({ path: path.join(out, 'nbk-chat-phone.png'), fullPage: true });

  // конспект открывается из кэша без нового запроса
  await pane(p, 'studio'); await tile(p, 'sum');
  ok((await calls(p)).filter(x => x.action === 'notes').length === 1 && /Главное:/.test(await view(p)), 'конспект — из того же ответа, без второго запроса');

  // видеопересказ
  await pane(p, 'studio'); await tile(p, 'video');
  ok(await p.locator('.vstage').count() === 1 && await p.locator('.vbar button').count() === 5, 'видеопересказ: экран и 5 слайдов');
  ok(/Корень за три минуты/i.test(await p.locator('.vstage').innerText()), 'первый слайд — название урока');
  await p.click('#vp'); await p.waitForTimeout(400);
  ok(/Пауза/.test(await p.locator('#vp').innerText()), 'видео играет');
  await p.click('#vnext'); await p.waitForTimeout(300);
  ok(/Всасывание воды/.test(await p.locator('.vstage').innerText()), '«вперёд» — следующий слайд');
  await p.screenshot({ path: path.join(out, 'nbk-video-phone.png') });

  // аудиопересказ: выбор формата
  await pane(p, 'studio'); await tile(p, 'audio', 300);
  ok(await p.locator('.ov [data-o]').count() === 4, 'аудиопересказ: 4 формата');
  await p.click('.ov [data-o="debate"]'); await p.waitForTimeout(700);
  ok((await calls(p)).some(x => x.action === 'podcast' && x.format === 'debate') && await p.locator('.podl p').count() === 8, 'формат «Дебаты»: сценарий и плеер');

  // отчёты: пособие и свой отчёт
  await pane(p, 'studio'); await tile(p, 'report', 300);
  ok(await p.locator('.ov [data-o]').count() === 7, 'отчёты: 7 видов');
  await p.click('.ov [data-o="guide"]'); await p.waitForTimeout(700);
  ok(/Учебное пособие/.test(await view(p)) && /Что делает корень/.test(await view(p)), 'учебное пособие показано');
  await pane(p, 'studio'); await tile(p, 'report', 300);
  ok(await p.locator('.ov [data-o="guide"] .rd').count() === 1, 'готовый отчёт помечен «готово»');
  await p.click('.ov [data-o="custom"]'); await p.fill('#cstq', 'таблица отличий корней'); await p.click('#csgo'); await p.waitForTimeout(700);
  ok((await calls(p)).some(x => x.action === 'report' && x.kind === 'custom' && x.prompt === 'таблица отличий корней') && /Свой отчёт/.test(await view(p)), 'свой отчёт по запросу');

  // карточки и тест
  await pane(p, 'studio'); await tile(p, 'cards');
  ok(/Главный корень/.test(await view(p)) && /1 \/ 2/.test(await view(p)), 'карточки главы');
  await pane(p, 'studio'); await tile(p, 'quiz');
  ok(/Все вопросы — 1/.test(await view(p)), 'тест по выбранным главам');

  // несколько источников
  await pane(p, 'src');
  await p.check('[data-s="106"]'); await p.waitForTimeout(300);
  ok(/выбрано 2 из 5/.test(await view(p)), 'выбрано 2 источника');
  await pane(p, 'chat'); await p.click('[data-sg]'); await p.waitForTimeout(600);
  c = await calls(p);
  ok(JSON.stringify(c.filter(x => x.action === 'ask').pop().chapter_ids) === '[105,106]', 'чат по двум источникам');
  ok(/Как связаны эти параграфы/.test(await p.locator('#sugg').innerHTML()), 'подсказка «Как связаны…» для нескольких источников');
  await pane(p, 'src');
  await p.click('[data-crs="anatomy"]'); await p.waitForTimeout(200);
  ok(/Органы пищеварения/.test(await view(p)), 'источники другого курса (анатомия)');
  await go(p, '#tests');
  ok(!(await p.evaluate(() => speechSynthesis.speaking)), 'уход со страницы останавливает чтение');
  ok(!p.errs.length, 'без ошибок JS: ' + p.errs.join('; '));
  await p.context().close();

  // ---- компьютер, админ, готовые материалы ----
  p = await open(b, { viewport: { width: 1440, height: 950 } }, '#nbk', { notes: true, admin: true });
  ok(await p.locator('.side a[href="#nbk"]').count() === 1, 'пункт «Ноутбук» в боковом меню');
  ok(await p.locator('.nbkp[data-p="src"]').isVisible() && await p.locator('.nbkp[data-p="studio"]').isVisible() && await p.locator('#chat').isVisible(), 'на компьютере три колонки: источники, чат, студия');
  ok(await p.locator('[data-st="map"] .rd').count() === 1 && await p.locator('[data-st="report"] .rd').count() === 1, 'готовые материалы помечены «готово»');
  await p.screenshot({ path: path.join(out, 'nbk-desktop.png') });
  await tile(p, 'map'); await p.click('[data-all="1"]'); await p.waitForTimeout(200);
  ok(!(await calls(p)).some(x => x.action === 'notes'), 'готовая карта — без запроса к AI');
  ok(await p.locator('[data-re]').count() === 1, 'админ видит «пересоздать»');
  await p.screenshot({ path: path.join(out, 'nbk-map-desktop.png') });
  await tile(p, 'video', 900);
  await p.screenshot({ path: path.join(out, 'nbk-video-desktop.png') });
  await p.click('[data-g="106"]'); await p.waitForTimeout(700);
  ok(/Обзор источника/.test(await view(p)) && await p.locator('[data-add]').count() === 1, 'обзор источника с кнопкой «Добавить в источники»');
  await p.click('#nbnew'); await p.fill('#ntt', 'Моя заметка'); await p.fill('#ntb', 'Корень — орган'); await p.click('#nts'); await p.waitForTimeout(200);
  ok(await p.locator('.nbkn').count() === 1 && /Корень — орган/.test(await view(p)), 'своя заметка сохраняется');
  ok(!p.errs.length, 'без ошибок JS (десктоп): ' + p.errs.join('; '));
  await b.close();
  console.log(fails ? `\n${fails} FAIL` : '\nвсё ок'); process.exit(fails ? 1 : 0);
})();
