// Сквозная проверка функции «ai» на настоящем PostgreSQL + PostgREST и подставном Gemini.
// Запуск (нужны postgres с sql/stage2.sql и sql/stage4.sql и PostgREST на :3999 — см. описание в коммите):
//   AI_NO_SERVE=1 deno run -A test/ai-function.test.ts
const SECRET = 'test-secret-test-secret-test-secret-1234';
const REST = Deno.env.get('PGRST') || 'http://localhost:3999';
const ADMIN = '00000000-0000-0000-0000-00000000000a', DANA = '00000000-0000-0000-0000-00000000000b';

async function jwt(payload: Record<string, unknown>) {
  const enc = (o: unknown) => btoa(typeof o === 'string' ? o : JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const head = enc({ alg: 'HS256', typ: 'JWT' }), body = enc({ exp: Math.floor(Date.now() / 1000) + 3600, ...payload });
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(head + '.' + body)));
  return head + '.' + body + '.' + btoa(String.fromCharCode(...sig)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
const SERVICE = await jwt({ role: 'service_role' }), ANON = await jwt({ role: 'anon' });
const T_DANA = await jwt({ role: 'authenticated', sub: DANA }), T_ADMIN = await jwt({ role: 'authenticated', sub: ADMIN });
Deno.env.set('SUPABASE_URL', 'http://sb.test'); Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', SERVICE); Deno.env.set('SUPABASE_ANON_KEY', ANON);
Deno.env.set('GEMINI_API_KEY', 'fake-key'); Deno.env.set('GEMINI_MODEL', 'bad-model');

// --- подставной Gemini ---
const calls: { model: string; system: string; prompt: string; json: boolean }[] = [];
let mode: 'ok' | 'leak-once' | '429' = 'ok';
function fakeGemini(model: string, body: any): Response {
  if (model === 'bad-model') return Response.json({ error: { message: 'models/bad-model is not found' } }, { status: 404 });
  const prompt = body.contents.map((c: any) => c.parts[0].text).join('\n---\n'), system = body.systemInstruction.parts[0].text;
  const json = body.generationConfig.responseMimeType === 'application/json';
  calls.push({ model, system, prompt, json });
  if (mode === '429') return Response.json({ error: { message: 'quota' } }, { status: 429 });
  let text = 'Объяснение: **гликолиз** идёт в цитоплазме.\nЗапомни: пируват — конец гликолиза.';
  if (/Составь 5 НОВЫХ/.test(prompt)) text = JSON.stringify([...Array(5)].map((_, i) => ({ q: 'Похожий ' + i, options: ['a', 'b', 'c', 'd'], answer: i % 4, why: 'потому что' })));
  else if (/Оцени каждый вопрос/.test(prompt)) text = JSON.stringify([...prompt.matchAll(/id (\d+):/g)].map((m, i) => ({ id: +m[1], level: (i % 3) + 1 })));
  else if (/наводящую подсказку/.test(prompt)) { text = mode === 'leak-once' ? 'Правильный ответ C) пируват' : 'Подумай, чем заканчивается расщепление глюкозы в цитоплазме.'; if (mode === 'leak-once') mode = 'ok'; }
  return Response.json({ candidates: [{ content: { parts: [{ text: 'черновик', thought: true }, { text }] } }] });
}
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const req = new Request(input as any, init);
  const u = new URL(req.url);
  if (u.host === 'sb.test' && u.pathname.startsWith('/rest/v1/')) {
    const h = new Headers(req.headers); h.delete('apikey');
    return realFetch(REST + u.pathname.slice(8) + u.search, { method: req.method, headers: h, body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.text() });
  }
  if (u.host === 'sb.test' && u.pathname === '/auth/v1/user') {
    const t = (req.headers.get('Authorization') || '').slice(7);
    const sub = t === T_DANA ? DANA : t === T_ADMIN ? ADMIN : null;
    return sub ? Response.json({ id: sub, aud: 'authenticated', role: 'authenticated' }) : Response.json({ msg: 'invalid JWT' }, { status: 401 });
  }
  if (u.host === 'generativelanguage.googleapis.com') return fakeGemini(u.pathname.match(/models\/([^:]+)/)![1], await req.json());
  throw new Error('неожиданный запрос ' + req.url);
}) as typeof fetch;

const { handle } = await import('../supabase/functions/ai/index.ts');
const call = async (tok: string | null, body: unknown) => {
  const r = await handle(new Request('http://fn/ai', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) }));
  return { status: r.status, ...(await r.json()) };
};
const sql = async (path: string, tok = SERVICE, init: RequestInit = {}) => (await realFetch(REST + path, { ...init, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', ...(init.headers || {}) } })).json();
const qid = async (ch: number, num: number) => (await sql(`/questions?chapter_id=eq.${ch}&num=eq.${num}&select=id`))[0].id;
const used = async () => ((await sql(`/ai_usage?user_id=eq.${DANA}&select=used`))[0]?.used ?? 0);

let fails = 0; const ok = (c: unknown, m: string) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };
await realFetch(REST + '/ai_usage?user_id=not.is.null', { method: 'DELETE', headers: { Authorization: 'Bearer ' + SERVICE } });
await realFetch(REST + '/ai_cache?kind=not.is.null', { method: 'DELETE', headers: { Authorization: 'Bearer ' + SERVICE } });
await realFetch(REST + '/ai_advice?day=not.is.null', { method: 'DELETE', headers: { Authorization: 'Bearer ' + SERVICE } });
await realFetch(REST + '/questions?chapter_id=eq.9', { method: 'PATCH', headers: { Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' }, body: JSON.stringify({ level_ai: null }) });
const q1 = await qid(9, 1), q2 = await qid(9, 2), q5 = await qid(9, 5), qt = await qid(1001, 1);

// вход
ok((await call(null, { action: 'explain', question_id: q1 })).status === 401, 'без входа — 401');
ok((await call('garbage', { action: 'explain', question_id: q1 })).status === 401, 'поддельный токен — 401');

// объяснение
let r = await call(T_DANA, { action: 'explain', question_id: q2, chosen: 'A' });
ok(r.status === 200 && /гликолиз/.test(r.text) && !/черновик/.test(r.text), 'объяснение пришло, «мысли» модели отброшены');
ok(r.left === 29 && await used() === 1, 'списан 1 запрос: осталось ' + r.left);
ok(calls.at(-1)!.model === 'gemini-flash-latest', 'несуществующая модель → запасная: ' + calls.at(-1)!.model);
ok(/Правильный ответ: C/.test(calls.at(-1)!.prompt) && /выбрал A — это неверно/.test(calls.at(-1)!.prompt) && !/<b>/.test(calls.at(-1)!.prompt), 'в запросе: правильный ответ с сервера, выбор ученика, без HTML');
const n = calls.length;
r = await call(T_DANA, { action: 'explain', question_id: q2, chosen: 'A' });
ok(r.cached && calls.length === n && await used() === 1, 'повтор — из кэша, лимит не тратится');
r = await call(T_DANA, { action: 'explain', question_id: q2, chosen: 'B' });
ok(r.status === 200 && !r.cached && await used() === 2, 'другой выбранный вариант — новый запрос');
r = await call(T_DANA, { action: 'explain', question_id: q5, chosen: 'A' });
ok(r.status === 403 && /после того, как ты сдашь/.test(r.error), 'вопрос, который ученик не сдавал, — 403');
r = await call(T_ADMIN, { action: 'explain', question_id: q5, chosen: 'A' });
ok(r.status === 200 && r.left === null, 'админ — без проверки сдачи и без лимита');

// подсказка
mode = 'leak-once'; const before = calls.length;
r = await call(T_DANA, { action: 'hint', question_id: q5 });
ok(r.status === 200 && !/C\)|пируват/.test(r.text) && calls.length === before + 2, 'подсказка со спойлером отброшена, вторая без ответа');
ok((await call(T_DANA, { action: 'hint', question_id: qt })).status === 403, 'в олимпиадных турах подсказок нет');

// разбор логики ученика
r = await call(T_DANA, { action: 'logic', question_id: q2, chosen: 'A', why: 'думал, что всё идёт в ядре' });
ok(r.status === 200 && /думал, что всё идёт в ядре/.test(calls.at(-1)!.prompt) && /выбрал A — неверно/.test(calls.at(-1)!.prompt), 'логика: рассуждение и выбор ушли в запрос');
ok((await call(T_DANA, { action: 'logic', question_id: q2, chosen: 'A', why: ' ' })).status === 400, 'логика: пустое рассуждение — 400');

// похожие вопросы
r = await call(T_DANA, { action: 'similar', question_id: q1 });
ok(r.status === 200 && r.items?.length === 5 && calls.at(-1)!.json, '5 похожих вопросов в JSON');
r = await call(T_DANA, { action: 'similar', question_id: q1 });
ok(r.cached && r.items.length === 5, 'похожие — из общего кэша');

// чат с контекстом главы
r = await call(T_DANA, { action: 'chat', chapter_id: 9, messages: [{ role: 'user', text: 'Что такое гликолиз?' }, { role: 'model', text: 'Это…' }, { role: 'user', text: 'А где он идёт?' }] });
ok(r.status === 200 && /главу 9 «Клеточное дыхание»/.test(calls.at(-1)!.system) && /Гликолиз; Цикл Кребса|Цикл Кребса; Гликолиз/.test(calls.at(-1)!.system), 'чат: контекст главы и её темы в системном промпте');
ok(/А где он идёт\?/.test(calls.at(-1)!.prompt), 'чат: история передана');

// совет по ошибкам
r = await call(T_DANA, { action: 'advice' });
ok(r.status === 200 && /гл\. 9 «Клеточное дыхание»: освоено 1 из 6, точность 25%/.test(calls.at(-1)!.prompt), 'совет: сводка по ошибкам из базы от имени ученика');
const u1 = await used();
r = await call(T_DANA, { action: 'advice' });
ok(r.cached && await used() === u1, 'совет повторно за день — бесплатно');

// ошибки Gemini возвращают запрос
mode = '429'; const u2 = await used();
r = await call(T_DANA, { action: 'explain', question_id: q2, chosen: 'D' });
ok(r.status === 429 && await used() === u2, 'Gemini 429 — понятная ошибка, запрос возвращён');
mode = 'ok';

// дневной лимит
await realFetch(REST + `/ai_usage?user_id=eq.${DANA}`, { method: 'PATCH', headers: { Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' }, body: JSON.stringify({ used: 30 }) });
r = await call(T_DANA, { action: 'explain', question_id: q2, chosen: 'D' });
ok(r.status === 429 && /лимит AI исчерпан/.test(r.error) && await used() === 30, 'после 30 запросов — отказ');
r = await call(T_DANA, { action: 'explain', question_id: q2, chosen: 'A' });
ok(r.status === 200 && r.cached, 'кэш работает и после лимита');

// уровни (админ)
ok((await call(T_DANA, { action: 'levels', chapter_id: 9 })).status === 403, 'уровни: ученику нельзя');
r = await call(T_ADMIN, { action: 'levels', chapter_id: 9 });
const lv = await sql('/questions?chapter_id=eq.9&select=level_ai&order=num');
ok(r.done === 6 && r.left === 0 && lv.every((x: any) => [1, 2, 3].includes(x.level_ai)), 'уровни: проставлены level_ai всем 6');

// права в базе
const asDana = await realFetch(REST + '/ai_cache?select=body', { headers: { Authorization: 'Bearer ' + T_DANA } }).then(x => x.json());
ok(Array.isArray(asDana) && asDana.length === 0, 'ученик не читает кэш напрямую');
const take = await realFetch(REST + '/rpc/ai_take', { method: 'POST', headers: { Authorization: 'Bearer ' + T_DANA, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_user: DANA, p_limit: 999 }) });
ok(take.status === 401 || take.status === 403, 'ученик не может сам вызвать ai_take: ' + take.status);
const ans = await realFetch(REST + '/answers?select=answer', { headers: { Authorization: 'Bearer ' + T_DANA } }).then(x => x.json());
ok(Array.isArray(ans) && ans.length === 0, 'ответы ученику по-прежнему не видны');

// нет ключа
Deno.env.delete('GEMINI_API_KEY');
r = await call(T_DANA, { action: 'chat', messages: [{ role: 'user', text: 'привет' }] });
ok(r.status === 503 || r.status === 429, 'без ключа — понятная ошибка: ' + (r.error || '').slice(0, 60));

console.log(fails ? `FAILED: ${fails}` : 'ALL OK');
Deno.exit(fails ? 1 : 0);
