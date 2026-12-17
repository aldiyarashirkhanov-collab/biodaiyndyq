// Курсы для 7 классов (этап 7) в браузере на поддельном Supabase: node test/stage7.test.js
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };

// u1 — тот, кто вошёл. migrated — запущен ли stage7.sql (есть колонки course/draft/grade).
const seed = ({ admin = false, grade = null, migrated = true, ask = false }) => `window.DOMPurify = { sanitize: h => h };
${ask ? 'window.__ASKGRADE = true;' : ''}
window.__DB = {
  profiles: [{ id: 'u1', display_name: 'Айгерим', username: 'aigerim', is_admin: ${admin}${migrated ? `, grade: ${grade}, course: null` : ''} }, { id: 'u2', display_name: 'Дана' }],
  chapters: [
    { id: 28, title: 'Протисты', kind: 'chapter'${migrated ? ", course: 'campbell', draft: false" : ''} },
    { id: 105, title: 'Строение цветка', kind: 'chapter'${migrated ? ", course: 'botany', draft: false" : ''} },
    { id: 106, title: 'Плоды и семена', kind: 'chapter'${migrated ? ", course: 'botany', draft: true" : ''} },
    { id: 203, title: 'Кишечнополостные', kind: 'chapter'${migrated ? ", course: 'zoology', draft: true" : ''} }],
  questions: [
    { id: 1, chapter_id: 28, num: 1, body: 'Какие протисты имеют хлоропласты?', options: [{ l: 'A', h: 'эвглена' }, { l: 'B', h: 'амёба' }], topic: 'Протисты' },
    { id: 2, chapter_id: 105, num: 1, body: 'Сколько тычинок у цветка крестоцветных?', options: [{ l: 'A', h: '4' }, { l: 'B', h: '6' }], topic: 'Цветок' },
    { id: 3, chapter_id: 203, num: 1, body: 'Какие клетки гидры стрекательные?', options: [{ l: 'A', h: 'книдоциты' }, { l: 'B', h: 'нейроны' }], topic: 'Гидра' }],
  answers: [], attempts: [], app_settings: [{ key: 'invite_code', value: 'x' }], reports: [], bookmarks: [],
  decks: [
    { id: 1, title: 'Протисты: термины', chapter_id: 28, source: 'anki'${migrated ? ", course: 'campbell'" : ''} },
    { id: 2, title: 'Цветок', chapter_id: 105, source: 'anki'${migrated ? ", course: 'botany'" : ''} },
    { id: 3, title: 'Латинские названия растений', chapter_id: null, source: 'anki'${migrated ? ", course: 'botany'" : ''} },
    { id: 4, title: 'Старая общая колода', chapter_id: null, source: 'anki'${migrated ? ", course: 'campbell'" : ''} },
    { id: 5, title: 'Гидра', chapter_id: 203, source: 'anki'${migrated ? ", course: 'zoology'" : ''} }],
  materials: [
    { id: 1, section: 'books', title: 'Campbell Biology', url: 'https://drive.google.com/a', chapter_ids: [], status: 'published', created_by: 'u9', created_at: '2025-01-01T00:00:00Z'${migrated ? ", course: 'campbell'" : ''} },
    { id: 2, section: 'books', title: 'Ботаника 7 класс', url: 'https://drive.google.com/b', chapter_ids: [105], status: 'published', created_by: 'u9', created_at: '2025-01-01T00:00:00Z'${migrated ? ", course: 'botany'" : ''} },
    { id: 3, section: 'olymp', title: 'Сборник задач для всех', url: 'https://drive.google.com/c', chapter_ids: [], status: 'published', created_by: 'u9', created_at: '2025-01-01T00:00:00Z'${migrated ? ', course: null' : ''} }]
};
window.__RPC = { chapter_stats: [{ chapter_id: 28, questions: 1, with_answers: 1 }, { chapter_id: 105, questions: 1, with_answers: 1 }, { chapter_id: 106, questions: 0, with_answers: 0 }, { chapter_id: 203, questions: 1, with_answers: 1 }],
  my_reports: [], my_deck_stats: [], material_authors: [], answerable_questions: (a, db) => db.questions.filter(q => a.p_chapters.includes(q.chapter_id)).map(q => q.id) };`;

async function open(b, dev, hash, opts) {
  const ctx = await b.newContext(dev);
  await ctx.addInitScript(() => localStorage.setItem('tb_theme', 'light'));
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith('http://tb.test/')) return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.includes('supabase-js')) return r.fulfill({ body: seed(opts) + mock, contentType: 'text/javascript' });
    if (u.includes('fonts.g')) return r.continue(); return r.abort(); });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
  await p.goto('http://tb.test/' + hash); await p.waitForTimeout(1000);
  return p;
}
const DB = (p, t) => p.evaluate(t => window.__DB[t], t);
const go = async (p, h) => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForTimeout(600); };
const text = (p, sel) => p.locator(sel).innerText();

(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });

  // ---- новый ученик 7 класса, телефон ----
  let p = await open(b, devices['iPhone 13'], '#home', { ask: true });
  ok(/В каком ты классе/.test(await p.locator('body').innerText()), 'первый вход: вопрос про класс');
  await p.screenshot({ path: path.join(out, 's7-grade-phone.png') });
  await p.click('[data-g="7"]'); await p.waitForTimeout(800);
  const u1 = (await DB(p, 'profiles'))[0];
  ok(u1.grade === 7 && u1.course === 'botany', 'класс 7 и курс «Ботаника» сохранены в профиле');
  ok(/🌿/.test(await text(p, '#tcrs')), 'в шапке — кнопка курса 🌿');
  ok(/Карта глав по ботанике/.test(await text(p, '#view')), 'на «Обзоре» — карта глав по ботанике');
  const cells = await p.locator('.cmc b').allInnerTexts();
  ok(cells.join() === '5', 'на карте только опубликованная глава ботаники, номер по книге: ' + cells.join());
  await p.screenshot({ path: path.join(out, 's7-home-botany-phone.png'), fullPage: true });

  await go(p, '#tests');
  const chs = await p.locator('#chg .ch .n').allInnerTexts();
  ok(chs.length === 1 && /^Глава 5/.test(chs[0]), 'в «Тестах» одна глава: «Глава 5» (черновик 6 и Кэмпбелл скрыты): ' + chs.join(' | '));
  await p.click('#chg .ch'); await p.waitForTimeout(300);
  ok(/Ботаника · Глава 5/.test(await p.locator('.small.muted').first().innerText()) && /Строение цветка/.test(await p.locator('h2').last().innerText()), 'окно главы: «Ботаника · Глава 5»');
  await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelectorAll('.ov, .overlay').forEach(x => x.remove()));

  await go(p, '#search?q=' + encodeURIComponent('тычин'));
  ok(await p.locator('.sri').count() === 1 && /ботаника, гл\. 5/.test(await p.locator('.sri').innerText()), 'поиск находит вопрос ботаники с подписью «ботаника, гл. 5»');
  await go(p, '#search?q=' + encodeURIComponent('протисты'));
  ok(await p.locator('.sri').count() === 0, 'поиск не показывает вопросы Кэмпбелла в курсе ботаники');

  await go(p, '#cards');
  const dk = await p.locator('.deck .t').allInnerTexts();
  ok(dk.sort().join('|') === 'Латинские названия растений|Цветок', 'карточки: только колоды ботаники: ' + dk.join(', '));
  ok(/Гл\. 5/.test(await p.locator('.deck', { hasText: 'Цветок' }).innerText()), 'на колоде номер главы по книге');

  await go(p, '#mat');
  const mt = await p.locator('#mlist .mt').allInnerTexts();
  ok(mt.sort().join('|') === 'Ботаника 7 класс|Сборник задач для всех', 'материалы: ботаника и общие, без Кэмпбелла: ' + mt.join(', '));
  ok(/гл\. 5/.test(await p.locator('#mlist .mat', { hasText: 'Ботаника 7 класс' }).innerText()), 'у материала — глава по книге (5, а не 105)');

  // смена курса
  await p.click('#tcrs');
  ok(await p.locator('[data-crs="anatomy"]').count() > 0, 'в выборе курса есть «Анатомия»');
  await p.click('[data-crs="zoology"]'); await p.waitForTimeout(700);
  ok((await DB(p, 'profiles'))[0].course === 'zoology', 'курс сменён и сохранён');
  ok(await p.locator('#mlist .mt').allInnerTexts().then(t => t.join() === 'Сборник задач для всех'), 'зоология: в материалах только общее');
  await go(p, '#home');
  ok(/Главы по зоологии скоро появятся/.test(await text(p, '#view')), 'зоология без опубликованных глав: «скоро появятся»');
  await p.screenshot({ path: path.join(out, 's7-zoology-empty-phone.png'), fullPage: true });
  await p.click('#view [data-crs="campbell"]'); await p.waitForTimeout(700);
  ok(/Карта глав Кэмпбелла/.test(await text(p, '#view')) && (await p.locator('.cmc b').allInnerTexts()).join() === '28', 'кнопка из пустого курса переключает на Кэмпбелла');
  ok(p.errs.length === 0, 'нет ошибок JS: ' + p.errs.join(' | '));
  await p.close();

  // ---- ученик 9 класса: выбрал 9 → Кэмпбелл, всё как раньше ----
  p = await open(b, devices['iPad (gen 7)'], '#tests', { ask: true });
  await p.click('[data-g="9"]'); await p.waitForTimeout(700);
  ok((await p.locator('#chg .ch .n').allInnerTexts()).join() === 'Глава 28', '9 класс: Кэмпбелл, глава 28');
  await go(p, '#cards');
  ok((await p.locator('.deck .t').allInnerTexts()).sort().join('|') === 'Протисты: термины|Старая общая колода', 'карточки Кэмпбелла и старая колода без главы');
  await go(p, '#profile');
  ok(await p.locator('#gr').inputValue() === '9', 'в профиле виден класс');
  await p.selectOption('#gr', '8'); await p.waitForTimeout(300);
  ok((await DB(p, 'profiles'))[0].grade === 8, 'класс меняется в профиле');
  await p.screenshot({ path: path.join(out, 's7-profile-ipad.png'), fullPage: true });
  ok(p.errs.length === 0, 'iPad: нет ошибок JS: ' + p.errs.join(' | '));
  await p.close();

  // ---- база ещё без stage7.sql: класс и курс в localStorage, сайт работает ----
  p = await open(b, devices['iPhone 13'], '#home', { ask: true, migrated: false });
  await p.click('[data-g="7"]'); await p.waitForTimeout(700);
  ok(/Карта глав по ботанике/.test(await text(p, '#view')), 'без обновления базы курс определяется по номеру главы');
  ok(await p.evaluate(() => localStorage.getItem('tb_course_u1')) === '"botany"', 'курс запомнен в браузере');
  ok(p.errs.length === 0, 'без stage7: нет ошибок JS: ' + p.errs.join(' | '));
  await p.close();

  // ---- админ ----
  p = await open(b, devices['iPad (gen 7)'], '#admin', { admin: true, grade: 9 });
  const crd = await text(p, '#crsc');
  ok(/Ботаника · Гл\. 6\. Плоды и семена/.test(crd) && /Зоология · Гл\. 3\. Кишечнополостные/.test(crd), 'админ: карточка «Черновики» с главами ботаники и зоологии');
  ok(await p.locator('#cps7').count() === 0, 'подсказки про stage7.sql нет — база обновлена');
  ok((await p.locator('#ik option').allInnerTexts()).some(t => /Ботаника/.test(t)), 'в загрузке глав можно выбрать «Ботаника»');
  await p.screenshot({ path: path.join(out, 's7-admin-ipad.png'), fullPage: true });
  await p.click('[data-dpub="203"]'); await p.waitForTimeout(700);
  ok((await DB(p, 'chapters')).find(c => c.id === 203).draft === false, 'черновик опубликован');
  ok(!/Кишечнополостные/.test(await text(p, '#crsc')), 'опубликованная глава ушла из черновиков');
  // в «Тестах» админ видит черновик с пометкой
  await p.click('#tcrs'); await p.click('[data-crs="botany"]'); await p.waitForTimeout(700);
  await go(p, '#tests');
  ok(/черновик/.test(await p.locator('#chg .ch', { hasText: 'Плоды и семена' }).innerText()), 'админ видит черновик в «Тестах» с пометкой');
  // новый материал в курсе ботаники: «5» → глава 105
  await go(p, '#mat'); await p.click('#madd');
  ok(await p.locator('#m_crs').inputValue() === 'botany', 'новый материал — по умолчанию в текущем курсе');
  await p.fill('#m_tt', 'Схема цветка'); await p.fill('#m_url', 'https://drive.google.com/x'); await p.fill('#m_ch', '5');
  await p.click('[data-y]'); await p.waitForTimeout(500);
  const sm = (await DB(p, 'materials')).find(m => m.title === 'Схема цветка');
  ok(sm && sm.course === 'botany' && sm.chapter_ids.join() === '105', 'материал сохранён: курс botany, глава 105: ' + JSON.stringify(sm && [sm.course, sm.chapter_ids]));
  ok(p.errs.length === 0, 'админ: нет ошибок JS: ' + p.errs.join(' | '));
  await b.close();
  console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
})();
