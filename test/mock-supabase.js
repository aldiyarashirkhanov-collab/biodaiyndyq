// Поддельный supabase-js для локальной проверки (без сети). Таблицы — в памяти.
(function () {
  const db = window.__DB = window.__DB || {
    profiles: [{ id: 'u1', display_name: 'Админ', is_admin: true }],
    chapters: [{ id: 28, title: 'Протисты', note: null, kind: 'chapter' }, { id: 30, title: 'Растения', note: null, kind: 'chapter' }],
    materials: [], app_settings: [{ key: 'invite_code', value: 'x' }]
  };
  // Класс уже выбран (этап 7), чтобы окно «В каком ты классе?» не закрывало страницу в старых тестах. __ASKGRADE — спросить.
  if (!window.__ASKGRADE) for (const p of db.profiles) try { if (localStorage.getItem('tb_grade_' + p.id) == null) localStorage.setItem('tb_grade_' + p.id, '9'); } catch {}
  const files = window.__FILES = {};
  let seq = 100;
  const rpcs = { chapter_stats: [{ chapter_id: 28, questions: 40, with_answers: 40 }, { chapter_id: 30, questions: 20, with_answers: 20 }], my_chapter_progress: [], my_journal_counts: [], user_streaks: [], my_topic_stats: [], leaderboard: [], leaderboard_all: [], my_review_summary: [] };
  Object.assign(rpcs, window.__RPC || {});
  function q(table) {
    let rows = () => (db[table] || []), filters = [], ord = null, op = 'select', payload = null, single = false, rng = null, cols = null, cnt = null;
    const b = {
      select(c, o) { if (op === 'select') { cols = c; cnt = o; } return b; }, order(k, o) { if (!ord) ord = [k, o?.ascending !== false]; return b; }, limit(n) { rng = [0, n - 1]; return b; }, range(a, z) { rng = [a, z]; return b; },
      lt(k, v) { filters.push(r => r[k] < v); return b; },
      gte(k, v) { filters.push(r => r[k] >= v); return b; },
      ilike(k, pat) { const rx = new RegExp('^' + pat.replace(/[.*+?^${}()|[\]]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'is'); filters.push(r => rx.test(String(r[k] ?? ''))); return b; },
      eq(k, v) { filters.push(r => r[k] === v); return b; }, in(k, v) { filters.push(r => v.includes(r[k])); return b; },
      contains(k, v) { filters.push(r => v.every(x => (r[k] || []).includes(x))); return b; },
      maybeSingle() { single = true; return b; }, single() { single = true; return b; },
      insert(v) { op = 'insert'; payload = v; return b; }, update(v) { op = 'update'; payload = v; return b; }, delete() { op = 'delete'; return b; }, upsert(v) { op = 'upsert'; payload = v; return b; },
      then(ok, no) { return Promise.resolve(run()).then(ok, no); }
    };
    function run() {
      if (!(table in db)) return { data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` } };
      const m = r => filters.every(f => f(r));
      if (op === 'insert' || op === 'upsert') {
        const pk = /^study_(live|prefs)$/.test(table) ? 'user_id' : table === 'questions' ? null : 'id', made = [];
        [].concat(payload).forEach(v => { const old = op === 'upsert' && pk && v[pk] != null && db[table].find(r => r[pk] === v[pk]);
          if (old) { Object.assign(old, v); made.push(old); } else { const r = { id: ++seq, created_at: new Date().toISOString(), chapter_ids: [], ...v }; db[table].push(r); made.push(r); } });
        return { data: single ? made[0] : made, error: null };
      }
      if (op === 'update') { db[table].filter(m).forEach(r => Object.assign(r, payload)); return { data: null, error: null }; }
      if (op === 'delete') { db[table] = db[table].filter(r => !m(r)); return { data: null, error: null }; }
      if (cols && window.__NOCOL && cols.split(',').some(c => window.__NOCOL.includes(c.trim()))) return { data: null, error: { code: '42703', message: 'column questions.level does not exist' } };
      let out = rows().filter(m).map(r => ({ ...r }));
      if (ord) out.sort((a, c) => (a[ord[0]] > c[ord[0]] ? 1 : -1) * (ord[1] ? 1 : -1));
      if (rng) out = out.slice(rng[0], rng[1] + 1);
      if (cols && cols !== '*' && !/[(*]/.test(cols)) { const ks = cols.split(',').map(c => c.trim()); out = out.map(r => Object.fromEntries(ks.map(k => [k, r[k]]))); }
      if (cnt?.count) return { data: cnt.head ? null : out, count: out.length, error: null };
      return { data: single ? out[0] || null : out, error: null };
    }
    return b;
  }
  const storage = { from(bucket) { return {
    upload: async (p, blob) => { files[bucket + '/' + p] = blob; return { data: { path: p }, error: null }; },
    remove: async ps => { ps.forEach(p => delete files[bucket + '/' + p]); return { data: null, error: null }; },
    getPublicUrl: p => ({ data: { publicUrl: files[bucket + '/' + p] ? URL.createObjectURL(files[bucket + '/' + p]) : 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 4"><rect width="3" height="4" fill="#2b6"/></svg>') } }),
    createSignedUrl: async p => ({ data: { signedUrl: 'https://example.test/signed/' + p }, error: null })
  }; } };
  window.supabase = { createClient: () => ({
    from: q, storage,
    functions: { invoke: async (name, { body }) => {
      if (!window.__AI) return { data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function' } };
      await new Promise(r => setTimeout(r, 30));
      try { return { data: await window.__AI(body), error: null }; }
      catch (e) { return { data: null, error: { name: 'FunctionsHttpError', message: 'Edge Function returned a non-2xx status code', context: new Response(JSON.stringify({ error: e.message }), { status: e.status || 500 }) } }; }
    } },
    rpc: async (n, a) => (n in rpcs ? { data: typeof rpcs[n] === 'function' ? rpcs[n](a, db) : rpcs[n], error: null } : { data: null, error: { message: 'no rpc ' + n } }),
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }), onAuthStateChange() {}, signOut: async () => ({}) }
  }) };
})();
