// Поддельный supabase-js для локальной проверки (без сети). Таблицы — в памяти.
(function () {
  const db = window.__DB = window.__DB || {
    profiles: [{ id: 'u1', display_name: 'Админ', is_admin: true }],
    chapters: [{ id: 28, title: 'Протисты', note: null, kind: 'chapter' }, { id: 30, title: 'Растения', note: null, kind: 'chapter' }],
    materials: [], app_settings: [{ key: 'invite_code', value: 'x' }]
  };
  const files = window.__FILES = {};
  let seq = 100;
  const rpcs = { chapter_stats: [{ chapter_id: 28, questions: 40, with_answers: 40 }, { chapter_id: 30, questions: 20, with_answers: 20 }], my_chapter_progress: [], my_journal_counts: [], user_streaks: [], my_topic_stats: [], leaderboard: [], leaderboard_all: [], my_review_summary: [] };
  Object.assign(rpcs, window.__RPC || {});
  function q(table) {
    let rows = () => (db[table] || []), filters = [], ord = null, op = 'select', payload = null, single = false;
    const b = {
      select() { return b; }, order(k, o) { ord = [k, o?.ascending !== false]; return b; }, limit() { return b; }, range() { return b; },
      eq(k, v) { filters.push(r => r[k] === v); return b; }, in(k, v) { filters.push(r => v.includes(r[k])); return b; },
      contains(k, v) { filters.push(r => v.every(x => (r[k] || []).includes(x))); return b; },
      maybeSingle() { single = true; return b; }, single() { single = true; return b; },
      insert(v) { op = 'insert'; payload = v; return b; }, update(v) { op = 'update'; payload = v; return b; }, delete() { op = 'delete'; return b; }, upsert(v) { op = 'insert'; payload = v; return b; },
      then(ok, no) { return Promise.resolve(run()).then(ok, no); }
    };
    function run() {
      if (!(table in db)) return { data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` } };
      const m = r => filters.every(f => f(r));
      if (op === 'insert') { [].concat(payload).forEach(v => db[table].push({ id: ++seq, created_at: new Date().toISOString(), chapter_ids: [], ...v })); return { data: null, error: null }; }
      if (op === 'update') { db[table].filter(m).forEach(r => Object.assign(r, payload)); return { data: null, error: null }; }
      if (op === 'delete') { db[table] = db[table].filter(r => !m(r)); return { data: null, error: null }; }
      let out = rows().filter(m).map(r => ({ ...r }));
      if (ord) out.sort((a, c) => (a[ord[0]] > c[ord[0]] ? 1 : -1) * (ord[1] ? 1 : -1));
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
    rpc: async n => (n in rpcs ? { data: rpcs[n], error: null } : { data: null, error: { message: 'no rpc ' + n } }),
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }), onAuthStateChange() {}, signOut: async () => ({}) }
  }) };
})();
