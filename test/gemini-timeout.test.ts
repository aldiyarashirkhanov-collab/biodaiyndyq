// Таймауты и «без размышлений» в gemini(): AI_NO_SERVE=1 AI_DEADLINE_MS=3000 deno run -A test/gemini-timeout.test.ts
Deno.env.set('AI_NO_SERVE', '1'); Deno.env.set('GEMINI_API_KEY', 'k'); Deno.env.set('GEMINI_MODEL', 'gemini-2.5-flash');
if (!Deno.env.get('AI_DEADLINE_MS')) Deno.env.set('AI_DEADLINE_MS', '3000');
const { gemini } = await import('../supabase/functions/ai/index.ts');
let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) fails++; };
const bodies: any[] = [];
const reply = (status: number, j: unknown) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });
const good = { candidates: [{ content: { parts: [{ text: 'ответ' }] } }] };
const orig = globalThis.fetch;
const silence = console.error; console.error = () => {};

// 1) flash-модели получают thinkingBudget: 0
globalThis.fetch = (async (_u: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return reply(200, good); }) as typeof fetch;
let r = await gemini('sys', [{ role: 'user', parts: [{ text: 'q' }] }]);
ok(r.text === 'ответ' && bodies[0].generationConfig.thinkingConfig?.thinkingBudget === 0, '2.5-flash: thinkingBudget = 0');

// 1б) «invalid argument» на thinkingConfig (так отвечает flash-lite-latest) — повтор без него
bodies.length = 0;
globalThis.fetch = (async (u: string, init: RequestInit) => { const b = JSON.parse(String(init.body)); bodies.push({ u, b });
  if (u.includes('gemini-2.5-flash:')) return reply(404, { error: { message: 'no longer available' } });
  return b.generationConfig.thinkingConfig ? reply(400, { error: { message: 'Request contains an invalid argument.' } }) : reply(200, good); }) as typeof fetch;
Deno.env.set('X', '1');
r = await gemini('sys', [{ role: 'user', parts: [{ text: 'q' }] }]);
ok(r.text === 'ответ' && r.model === 'gemini-flash-latest' && bodies[1].b.generationConfig.thinkingConfig?.thinkingLevel === 'low' && !bodies[2].b.generationConfig.thinkingConfig, '404 у 2.5 → следующая модель; «invalid argument» на thinkingLevel → повтор без него: ' + r.model);

// 2) модель отвергла thinkingConfig — повтор без него
bodies.length = 0; let n = 0;
globalThis.fetch = (async (_u: string, init: RequestInit) => { const b = JSON.parse(String(init.body)); bodies.push(b); n++;
  return b.generationConfig.thinkingConfig ? reply(400, { error: { message: 'Thinking budget is not supported for this model' } }) : reply(200, good); }) as typeof fetch;
r = await gemini('sys', [{ role: 'user', parts: [{ text: 'q' }] }]);
ok(r.text === 'ответ' && n === 2 && !bodies[1].generationConfig.thinkingConfig, 'отказ от thinkingConfig → повтор без него');

// 3) зависший Gemini: ответ понятной ошибкой до дедлайна, а не через 150 с
globalThis.fetch = ((_u: string, init: RequestInit) => new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(init.signal!.reason)))) as typeof fetch;
const t0 = Date.now(); let err: any = null;
try { await gemini('sys', [{ role: 'user', parts: [{ text: 'q' }] }]); } catch (e) { err = e; }
const ms = Date.now() - t0;
ok(err?.status === 504 && /слишком долго/.test(err.message), 'зависание → 504 «AI отвечает слишком долго»: ' + err?.message);
ok(ms < 4500, `уложились в дедлайн (${ms} мс при AI_DEADLINE_MS=3000)`);

// 4) все модели перегружены → 503
globalThis.fetch = (async () => reply(503, { error: { message: 'The model is overloaded' } })) as typeof fetch;
err = null; try { await gemini('sys', [{ role: 'user', parts: [{ text: 'q' }] }]); } catch (e) { err = e; }
ok(err?.status === 503, 'перегрузка → 503');

globalThis.fetch = orig; console.error = silence;
console.log(fails ? `\n${fails} FAIL` : '\nвсё ок'); Deno.exit(fails ? 1 : 0);
