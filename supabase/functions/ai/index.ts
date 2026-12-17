// biodaiyndyq. — AI-помощник. Supabase Edge Function «ai».
// Ключ Gemini берётся из секрета GEMINI_API_KEY и никогда не уходит в браузер.
// Каждый запрос: проверяем, кто вошёл; объяснения — только по вопросам, которые ученик уже сдавал;
// лимит новых запросов в день (по умолчанию 30, у админа без лимита); готовые ответы берём из общего кэша.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const LIMIT = Number(env('AI_DAILY_LIMIT') || 30);
const MODELS = [...new Set([env('GEMINI_MODEL'), 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'].filter(Boolean))];
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

class AiError extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const TUTOR = `Ты — опытный тренер по биологическим олимпиадам (областной этап, республика, IBO). Объясняешь по учебнику Campbell Biology.
Пиши по-русски, понятно школьнику 9–11 класса, но научно точно. Короткие абзацы, можно списки «- », ключевые термины выделяй **жирным**. Без заголовков с #, без таблиц.
Не выдумывай факты. Если вопрос некорректен или ключ ответа кажется спорным — честно скажи об этом.`;

// ---------- текст вопроса из HTML ----------
function plain(html: string): string {
  return String(html || '')
    .replace(/<img[^>]*>/gi, ' [рисунок] ')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}
type Q = { id: number; chapter_id: number; num: number; body: string; options: { l: string; h: string }[]; topic: string | null; answer?: string; chTitle?: string };
function qText(q: Q, withAnswer = true): string {
  const hasImg = /<img/i.test(q.body + JSON.stringify(q.options || []));
  return `${q.chapter_id > 1000 ? 'Олимпиадный тур' : `Глава ${q.chapter_id}${q.chTitle ? ` «${q.chTitle}»` : ''}`}${q.topic ? `, тема: ${q.topic}` : ''}
Вопрос: ${plain(q.body)}
Варианты:
${(q.options || []).map(o => `${o.l}) ${plain(o.h)}`).join('\n')}${withAnswer ? `\nПравильный ответ: ${q.answer || 'неизвестен'}` : ''}${hasImg ? '\n(В вопросе есть рисунок, которого ты не видишь: опирайся на текст, а если без рисунка нельзя понять — так и скажи.)' : ''}`;
}

// ---------- Gemini ----------
type Part = { text: string };
type Msg = { role: 'user' | 'model'; parts: Part[] };
async function gemini(system: string, contents: Msg[], opts: { json?: boolean; temperature?: number } = {}): Promise<{ text: string; model: string }> {
  const key = env('GEMINI_API_KEY');
  if (!key) throw new AiError('AI ещё не настроен: админ должен добавить секрет GEMINI_API_KEY в Supabase', 503);
  // Если модель перегружена или упёрлась в минутный лимит — пробуем следующую; два круга с паузой
  let last: AiError | null = null;
  const busy = new AiError('Gemini сейчас перегружен. Попробуй ещё раз через минуту.', 503);
  for (let round = 0; round < 2; round++) {
    if (round) await new Promise(r => setTimeout(r, 2000));
    for (const model of MODELS) {
      let r: Response;
      try {
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents,
            generationConfig: { temperature: opts.temperature ?? 0.4, maxOutputTokens: 8192, ...(opts.json ? { responseMimeType: 'application/json' } : {}) },
          }),
        });
      } catch { last = busy; continue; }
      const j = await r.json().catch(() => null);
      const em = String(j?.error?.message || '');
      if (r.status === 404 || (r.status === 400 && /not found|not supported|unknown model/i.test(em))) { last = last || new AiError('Модель Gemini не найдена: ' + model, 502); continue; }
      if (r.status === 400 && /api key/i.test(em)) throw new AiError('Ключ Gemini не подходит — админ должен проверить секрет GEMINI_API_KEY', 503);
      if (r.status === 429) { last = new AiError('Бесплатный лимит Gemini на эту минуту закончился. Попробуй через минуту.', 429); continue; }
      if (r.status >= 500 || /overloaded|high demand|unavailable|try again/i.test(em)) { last = busy; continue; }
      if (!r.ok) throw new AiError('Gemini: ' + (em || 'ошибка ' + r.status), 502);
      const parts = j?.candidates?.[0]?.content?.parts || [];
      const text = parts.filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text || '').join('').trim();
      if (!text) throw new AiError('Gemini не дал ответа (возможно, сработал фильтр). Попробуй ещё раз.', 502);
      return { text, model };
    }
    if (last?.status === 502) break; // ни одной модели не нашлось — второй круг не поможет
  }
  throw last || new AiError('Нет доступной модели Gemini', 502);
}
function parseJson<T>(s: string): T {
  const m = s.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  return JSON.parse(m) as T;
}

// ---------- контекст запроса ----------
type Ctx = {
  uid: string; isAdmin: boolean;
  // deno-lint-ignore no-explicit-any
  admin: any; user: any;
};
async function charge(c: Ctx): Promise<number | null> {
  if (c.isAdmin) return null;
  const { data, error } = await c.admin.rpc('ai_take', { p_user: c.uid, p_limit: LIMIT });
  if (error) throw error;
  if (data < 0) throw new AiError(`На сегодня лимит AI исчерпан (${LIMIT} новых запросов). Готовые объяснения из кэша по-прежнему открываются. Лимит обновится в полночь.`, 429);
  return LIMIT - data;
}
async function withCharge<T>(c: Ctx, fn: () => Promise<T>): Promise<{ res: T; left: number | null }> {
  const left = await charge(c);
  try { return { res: await fn(), left }; }
  catch (e) { if (left !== null) await c.admin.rpc('ai_refund', { p_user: c.uid }); throw e; }
}
async function loadQ(c: Ctx, id: number): Promise<Q> {
  const { data: q, error } = await c.admin.from('questions').select('id,chapter_id,num,body,options,topic').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!q) throw new AiError('Вопрос не найден', 404);
  const [{ data: a }, { data: ch }] = await Promise.all([
    c.admin.from('answers').select('answer').eq('question_id', id).maybeSingle(),
    c.admin.from('chapters').select('title').eq('id', q.chapter_id).maybeSingle(),
  ]);
  return { ...(q as Q), answer: a?.answer, chTitle: ch?.title };
}
async function mustHaveAnswered(c: Ctx, qid: number) {
  if (c.isAdmin) return;
  const { data, error } = await c.admin.rpc('ai_answered', { p_user: c.uid, p_question: qid });
  if (error) throw error;
  if (!data) throw new AiError('Объяснение открывается после того, как ты сдашь тест с этим вопросом.', 403);
}
async function cached(c: Ctx, qid: number, kind: string, chosen = '') {
  const { data } = await c.admin.from('ai_cache').select('body').eq('question_id', qid).eq('kind', kind).eq('chosen', chosen).maybeSingle();
  return data?.body as string | undefined;
}
async function putCache(c: Ctx, qid: number, kind: string, chosen: string, body: string, model: string) {
  await c.admin.from('ai_cache').upsert({ question_id: qid, kind, chosen, body, model, created_at: new Date().toISOString() });
}
const almatyDay = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);

// ---------- действия ----------
async function explain(c: Ctx, b: { question_id: number; chosen?: string }) {
  const qid = Number(b.question_id), chosen = /^[A-J]$/.test(String(b.chosen || '')) ? String(b.chosen) : '';
  await mustHaveAnswered(c, qid);
  const hit = await cached(c, qid, 'explain', chosen);
  if (hit) return { text: hit, cached: true };
  const q = await loadQ(c, qid);
  if (!q.answer) throw new AiError('У этого вопроса пока нет правильного ответа в базе.', 409);
  const verdict = !chosen ? 'Ученик не ответил.' : chosen === q.answer ? `Ученик выбрал ${chosen} — верно.` : `Ученик выбрал ${chosen} — это неверно.`;
  const { res, left } = await withCharge(c, () => gemini(TUTOR, [{ role: 'user', parts: [{ text: `${qText(q)}
${verdict}

Объясни разбор этого вопроса:
1) почему верен ответ ${q.answer} — суть механизма или факта;
${chosen && chosen !== q.answer ? `2) почему вариант ${chosen} неверен и в чём ловушка;\n` : ''}3) коротко — почему не подходят остальные варианты;
4) последней строкой: «Запомни: …» — одно правило.
Не больше 220 слов.` }] }]));
  await putCache(c, qid, 'explain', chosen, res.text, res.model);
  return { text: res.text, left };
}

async function hint(c: Ctx, b: { question_id: number }) {
  const qid = Number(b.question_id);
  const hit = await cached(c, qid, 'hint');
  if (hit) return { text: hit, cached: true };
  const q = await loadQ(c, qid);
  if (q.chapter_id > 1000) throw new AiError('В олимпиадных турах подсказок нет.', 403);
  const right = q.answer ? plain((q.options || []).find(o => o.l === q.answer)?.h || '') : '';
  const leaks = (t: string) => (q.answer && new RegExp(`(ответ|вариант|буква)\\s*[«"]?${q.answer}\\b|\\b${q.answer}\\)`, 'i').test(t)) || (right.length >= 8 && t.toLowerCase().includes(right.toLowerCase()));
  const { res, left } = await withCharge(c, async () => {
    for (let i = 0; i < 2; i++) {
      const r = await gemini(TUTOR, [{ role: 'user', parts: [{ text: `${qText(q)}

Ученик решает этот вопрос прямо сейчас. Дай ОДНУ наводящую подсказку в 1–3 предложениях: на какой принцип, факт или шаг рассуждения опереться.
Строго запрещено: называть правильный вариант, его букву или текст, прямо исключать варианты, писать «ответ — …».` }] }], { temperature: i ? 0.2 : 0.5 });
      if (!leaks(r.text)) return r;
    }
    throw new AiError('Не получилось сделать подсказку без спойлера. Попробуй порассуждать сам или открой объяснение после теста.', 502);
  });
  await putCache(c, qid, 'hint', '', res.text, res.model);
  return { text: res.text, left };
}

type Sim = { q: string; options: string[]; answer: number; why: string };
async function similar(c: Ctx, b: { question_id: number; fresh?: boolean }) {
  const qid = Number(b.question_id);
  await mustHaveAnswered(c, qid);
  if (!b.fresh) { const hit = await cached(c, qid, 'similar'); if (hit) return { items: JSON.parse(hit), cached: true }; }
  const q = await loadQ(c, qid);
  const { res, left } = await withCharge(c, async () => {
    const r = await gemini(TUTOR, [{ role: 'user', parts: [{ text: `${qText(q)}

Составь 5 НОВЫХ тренировочных вопросов на ту же тему и того же уровня (проверяют то же понимание, но с другими формулировками или ситуациями).
У каждого 4 варианта, ровно один верный. Ответ — JSON-массив из 5 объектов:
[{"q": "текст вопроса", "options": ["…", "…", "…", "…"], "answer": 0, "why": "1–2 предложения, почему верно"}]
answer — индекс верного варианта (0–3). Только JSON, по-русски.` }] }], { json: true, temperature: 0.7 });
    const items = parseJson<Sim[]>(r.text).filter(x => x && typeof x.q === 'string' && Array.isArray(x.options) && x.options.length >= 3 && Number.isInteger(x.answer) && x.answer >= 0 && x.answer < x.options.length)
      .slice(0, 5).map(x => ({ q: x.q.slice(0, 800), options: x.options.slice(0, 5).map(o => String(o).slice(0, 300)), answer: x.answer, why: String(x.why || '').slice(0, 600) }));
    if (items.length < 3) throw new AiError('Gemini вернул вопросы в неверном виде. Попробуй ещё раз.', 502);
    return { items, model: r.model };
  });
  await putCache(c, qid, 'similar', '', JSON.stringify(res.items), res.model);
  return { items: res.items, left };
}

async function chat(c: Ctx, b: { messages: { role: string; text: string }[]; chapter_id?: number }) {
  const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-12)
    .map(m => ({ role: (m.role === 'model' ? 'model' : 'user') as 'user' | 'model', parts: [{ text: String(m.text || '').slice(0, 2000) }] }))
    .filter(m => m.parts[0].text.trim());
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') throw new AiError('Пустой вопрос', 400);
  while (msgs[0].role !== 'user') msgs.shift();
  let sys = TUTOR + `\nЭто чат «Объясни тему». Отвечай только на вопросы по биологии и подготовке к олимпиадам; на посторонние темы вежливо откажи одной фразой. Обычно до 250 слов, если ученик не просит подробнее.`;
  if (b.chapter_id) {
    const [{ data: ch }, { data: tp }] = await Promise.all([
      c.admin.from('chapters').select('id,title').eq('id', b.chapter_id).maybeSingle(),
      c.admin.from('questions').select('topic').eq('chapter_id', b.chapter_id).not('topic', 'is', null).limit(400),
    ]);
    if (ch) sys += `\nУченик сейчас изучает главу ${ch.id} «${ch.title}» Кэмпбелла.${tp?.length ? ` Темы главы: ${[...new Set(tp.map((t: { topic: string }) => t.topic))].slice(0, 40).join('; ')}.` : ''} Привязывай ответы к этой главе.`;
  }
  const { res, left } = await withCharge(c, () => gemini(sys, msgs, { temperature: 0.6 }));
  return { text: res.text, left };
}

async function advice(c: Ctx, b: { fresh?: boolean }) {
  const day = almatyDay();
  if (!b.fresh) {
    const { data } = await c.admin.from('ai_advice').select('body').eq('user_id', c.uid).eq('day', day).maybeSingle();
    if (data) return { text: data.body, cached: true };
  }
  // Сводка по ошибкам считается в базе от имени самого ученика
  const [tp, pr, st, chs] = await Promise.all([
    c.user.rpc('my_topic_stats', { p_chapter: null }), c.user.rpc('my_chapter_progress'), c.admin.rpc('chapter_stats'),
    c.admin.from('chapters').select('id,title').lt('id', 1000),
  ]);
  const title = new Map((chs.data || []).map((x: { id: number; title: string }) => [x.id, x.title]));
  const avail = new Map((st.data || []).map((x: { chapter_id: number; with_answers: number }) => [x.chapter_id, Number(x.with_answers)]));
  const prog = (pr.data || []).filter((x: { answered: number }) => Number(x.answered) > 0)
    .map((x: { chapter_id: number; mastered: number; answered: number; correct: number }) => `гл. ${x.chapter_id} «${title.get(x.chapter_id) || ''}»: освоено ${x.mastered} из ${avail.get(x.chapter_id) ?? '?'}, точность ${Math.round(100 * x.correct / x.answered)}% (${x.answered} ответов)`);
  const weak = (tp.data || []).filter((x: { answered: number }) => Number(x.answered) >= 3)
    .sort((a: { correct: number; answered: number }, z: { correct: number; answered: number }) => a.correct / a.answered - z.correct / z.answered).slice(0, 12)
    .map((x: { chapter_id: number; topic: string; correct: number; answered: number }) => `гл. ${x.chapter_id}, «${x.topic}»: ${Math.round(100 * x.correct / x.answered)}% из ${x.answered}`);
  if (!prog.length) return { text: 'Пока мало данных: реши 2–3 теста по главам, и я подскажу, что повторить.', cached: true };
  const notStarted = ([...avail.keys()] as number[]).filter(id => id < 1000 && !(pr.data || []).some((x: { chapter_id: number; answered: number }) => x.chapter_id === id && Number(x.answered) > 0)).slice(0, 15);
  const { res, left } = await withCharge(c, () => gemini(TUTOR, [{ role: 'user', parts: [{ text: `Статистика ученика по тестбанку Кэмпбелла.
Главы:
${prog.join('\n')}
Самые слабые темы (точность):
${weak.join('\n') || 'нет данных по темам'}
Ещё не начатые главы: ${notStarted.join(', ') || 'нет'}

Дай совет на ближайшую неделю: 1) 2–3 главного пробела и почему они важны для олимпиады; 2) план из 4–6 конкретных шагов (какие главы/темы перечитать, что перерешать в журнале ошибок, на что сделать карточки); 3) одна мотивирующая фраза в конце. До 230 слов.` }] }], { temperature: 0.5 }));
  await c.admin.from('ai_advice').upsert({ user_id: c.uid, day, body: res.text, created_at: new Date().toISOString() });
  return { text: res.text, left };
}

// Уровни для вопросов без строки «Навык/Skill» в docx — только админ
async function levels(c: Ctx, b: { chapter_id: number }) {
  if (!c.isAdmin) throw new AiError('Только для админа', 403);
  const ch = Number(b.chapter_id);
  const { data: qs, error }: { data: Q[] | null; error: unknown } = await c.admin.from('questions').select('id,chapter_id,num,body,options,topic').eq('chapter_id', ch).is('level', null).is('level_ai', null).order('num').limit(20);
  if (error) throw error;
  if (!qs?.length) return { done: 0, left: 0 };
  const r = await gemini(`Ты оцениваешь сложность вопросов олимпиады по биологии по таксономии Блума.
1 — лёгкий: знание и понимание (вспомнить факт, термин, определение).
2 — средний: применение и анализ (применить принцип к ситуации, сравнить, разобрать данные или рисунок).
3 — сложный: синтез и оценка (несколько шагов рассуждения, эксперимент, прогноз, интерпретация неочевидных данных).`,
    [{ role: 'user', parts: [{ text: `Оцени каждый вопрос. Ответ — JSON-массив [{"id": число, "level": 1|2|3}] для всех вопросов.\n\n${qs.map(q => `id ${q.id}:\n${qText(q as Q, false)}`).join('\n\n')}` }] }], { json: true, temperature: 0.1 });
  const arr = parseJson<{ id: number; level: number }[]>(r.text);
  const ids = new Set(qs.map(q => q.id));
  let done = 0;
  for (const l of [1, 2, 3]) {
    const pick = arr.filter(x => ids.has(Number(x.id)) && Number(x.level) === l).map(x => Number(x.id));
    if (!pick.length) continue;
    const { error: e2 } = await c.admin.from('questions').update({ level_ai: l }).in('id', pick);
    if (e2) throw e2; done += pick.length;
  }
  const { count } = await c.admin.from('questions').select('id', { count: 'exact', head: true }).eq('chapter_id', ch).is('level', null).is('level_ai', null);
  return { done, left: count ?? 0 };
}

// ---------- Блокнот главы (как NotebookLM): конспект, карта понятий, вопросы к тексту, подкаст ----------
// Источник — текст параграфа учебника из таблицы chapter_texts (ученикам сам текст не отдаётся).
const NB = `Ты — учитель биологии и тренер школьников 7 класса, которые готовятся к олимпиадам.
Работаешь ТОЛЬКО по тексту параграфа школьного учебника, который тебе дан. Текст извлечён из PDF: в нём бывают разорванные слова,
подписи к рисункам и вопросы к параграфу — восстанавливай смысл, но не добавляй фактов, которых в тексте нет.
Пиши по-русски, просто, научно точно. Ключевые термины выделяй **жирным**. Без заголовков с #, без таблиц.`;
type MapNode = { t: string; c?: MapNode[] };
function cleanMap(n: unknown, depth = 0): MapNode | null {
  const o = n as { t?: unknown; text?: unknown; c?: unknown; children?: unknown };
  const t = String(o?.t ?? o?.text ?? '').trim().slice(0, 90);
  if (!t) return null;
  const kids = Array.isArray(o.c) ? o.c : Array.isArray(o.children) ? o.children : [];
  const c = depth >= 3 ? [] : kids.slice(0, 8).map(k => cleanMap(k, depth + 1)).filter(Boolean) as MapNode[];
  return c.length ? { t, c } : { t };
}
async function chapterSrc(c: Ctx, id: number) {
  const [{ data: ch }, { data: tx }] = await Promise.all([
    c.admin.from('chapters').select('id,title,draft,course').eq('id', id).maybeSingle(),
    c.admin.from('chapter_texts').select('body').eq('chapter_id', id).maybeSingle(),
  ]);
  if (!ch) throw new AiError('Глава не найдена', 404);
  if (ch.draft && !c.isAdmin) throw new AiError('Эта глава ещё не опубликована', 403);
  if (!tx?.body) throw new AiError('Для этой главы пока нет текста учебника', 404);
  return { title: ch.title as string, body: String(tx.body).slice(0, 30000) };
}
const srcBlock = (s: { title: string; body: string }) => `Параграф «${s.title}». Текст учебника:\n<<<\n${s.body}\n>>>`;

async function notes(c: Ctx, b: { chapter_id: number; fresh?: boolean }) {
  const id = Number(b.chapter_id);
  const { data: hit } = await c.admin.from('chapter_notes').select('summary,mindmap').eq('chapter_id', id).maybeSingle();
  if (hit?.summary && hit?.mindmap && !(b.fresh && c.isAdmin)) return { summary: hit.summary, mindmap: hit.mindmap, cached: true };
  const src = await chapterSrc(c, id);
  const { res, left } = await withCharge(c, async () => {
    const r = await gemini(NB, [{ role: 'user', parts: [{ text: `${srcBlock(src)}

Сделай по этому параграфу два материала и верни JSON-объект {"summary": "…", "mindmap": {…}}.

1) summary — конспект параграфа (300–450 слов), строки разделяй \\n:
- первая строка: «**Главное:** …» — суть параграфа в 1–2 предложениях;
- затем 3–5 смысловых блоков: строка-подзаголовок целиком **жирным**, под ней пункты «- » с фактами, числами и примерами из текста;
- затем строка «**Термины:**» и 6–10 пунктов «- **термин** — определение»;
- в конце строка «**Проверь себя:**» и 3 пункта «- вопрос?» (без ответов).

2) mindmap — карта понятий: {"t": "тема параграфа", "c": [ветви]}; 3–6 ветвей, у каждой 2–5 узлов, где нужно — третий уровень.
Каждый узел {"t": "1–6 слов", "c": [...]} (у листьев без "c"). Только понятия из текста.` }] }], { json: true, temperature: 0.3 });
    const j = parseJson<{ summary?: string; mindmap?: unknown }>(r.text);
    const summary = String(j.summary || '').trim().slice(0, 8000), mindmap = cleanMap(j.mindmap);
    if (summary.length < 200 || !mindmap?.c?.length) throw new AiError('Gemini вернул конспект в неверном виде. Попробуй ещё раз.', 502);
    return { summary, mindmap, model: r.model };
  });
  await c.admin.from('chapter_notes').upsert({ chapter_id: id, summary: res.summary, mindmap: res.mindmap, model: res.model, created_at: new Date().toISOString() });
  return { summary: res.summary, mindmap: res.mindmap, left };
}

async function ask(c: Ctx, b: { chapter_id: number; messages: { role: string; text: string }[] }) {
  const src = await chapterSrc(c, Number(b.chapter_id));
  const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-10)
    .map(m => ({ role: (m.role === 'model' ? 'model' : 'user') as 'user' | 'model', parts: [{ text: String(m.text || '').slice(0, 1500) }] }))
    .filter(m => m.parts[0].text.trim());
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') throw new AiError('Пустой вопрос', 400);
  while (msgs[0].role !== 'user') msgs.shift();
  const sys = `${NB}
Это чат «Вопросы к параграфу». ${srcBlock(src)}
Правила: отвечай, опираясь на этот текст, и где уместно приводи короткую цитату «…» из него.
Если в тексте ответа нет — начни с «В параграфе об этом не сказано», потом можешь кратко ответить из общих знаний, пометив «(не из учебника)».
На вопросы не по биологии вежливо откажи одной фразой. Обычно до 180 слов.`;
  const { res, left } = await withCharge(c, () => gemini(sys, msgs, { temperature: 0.4 }));
  return { text: res.text, left };
}

type Line = { s: string; t: string };
async function podcast(c: Ctx, b: { chapter_id: number; fresh?: boolean }) {
  const id = Number(b.chapter_id);
  const { data: hit } = await c.admin.from('chapter_notes').select('podcast').eq('chapter_id', id).maybeSingle();
  if (hit?.podcast && !(b.fresh && c.isAdmin)) return { lines: hit.podcast, cached: true };
  const src = await chapterSrc(c, id);
  const { res, left } = await withCharge(c, async () => {
    const r = await gemini(NB, [{ role: 'user', parts: [{ text: `${srcBlock(src)}

Напиши сценарий короткого аудиоподкаста (4–6 минут, 550–800 слов) по этому параграфу: живой разговор двух ведущих.
Алия — любопытная ученица, задаёт вопросы и подводит итоги; Тимур — знает тему и объясняет на примерах из текста.
Начните с интересного факта, пройдите все главные идеи параграфа, в конце — 3 вещи, которые надо запомнить.
Пиши для чтения вслух: короткие предложения, без скобок, списков, сокращений и спецсимволов; числа словами там, где так проще читать.
Ответ — JSON-массив реплик [{"s": "Алия" | "Тимур", "t": "реплика"}].` }] }], { json: true, temperature: 0.7 });
    const raw = parseJson<Line[] | { lines?: Line[] }>(r.text);
    const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.lines) ? raw.lines : [];
    const lines = arr.filter(x => x && typeof x.t === 'string' && x.t.trim())
      .map(x => ({ s: x.s === 'Тимур' ? 'Тимур' : 'Алия', t: x.t.replace(/[*#_`]/g, '').trim().slice(0, 1200) })).slice(0, 60);
    if (lines.length < 6) throw new AiError('Gemini вернул сценарий в неверном виде. Попробуй ещё раз.', 502);
    return { lines, model: r.model };
  });
  await c.admin.from('chapter_notes').upsert({ chapter_id: id, podcast: res.lines }, { onConflict: 'chapter_id' });
  return { lines: res.lines, left };
}

// ---------- вход ----------
export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return out({ error: 'POST only' }, 405);
  try {
    const url = env('SUPABASE_URL'), service = env('SUPABASE_SERVICE_ROLE_KEY'), anon = env('SUPABASE_ANON_KEY');
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!jwt) return out({ error: 'Войди в аккаунт' }, 401);
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: u, error: ue } = await admin.auth.getUser(jwt);
    if (ue || !u?.user) return out({ error: 'Войди в аккаунт заново' }, 401);
    const user = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: prof } = await admin.from('profiles').select('is_admin').eq('id', u.user.id).maybeSingle();
    const c: Ctx = { uid: u.user.id, isAdmin: !!prof?.is_admin, admin, user };
    const b = await req.json().catch(() => ({}));
    // ping: проверка, что функция развёрнута и ключ добавлен (лимит не тратит)
    const ping = async () => ({ ok: true, key: !!env('GEMINI_API_KEY'), limit: LIMIT, admin: c.isAdmin });
    const act: Record<string, (c: Ctx, b: any) => Promise<unknown>> = { explain, hint, similar, chat, advice, levels, ping, notes, ask, podcast };
    if (!act[b.action]) return out({ error: 'Неизвестное действие' }, 400);
    return out(await act[b.action](c, b));
  } catch (e) {
    const status = e instanceof AiError ? e.status : 500;
    if (!(e instanceof AiError)) console.error(e);
    return out({ error: e instanceof Error ? e.message : String(e) }, status);
  }
}

if (!Deno.env.get('AI_NO_SERVE')) Deno.serve(handle);
