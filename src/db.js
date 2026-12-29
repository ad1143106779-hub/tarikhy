// One tiny query interface over either engine. The rest of the app writes plain
// SQL with ? placeholders; this layer turns them into $1..$n for Postgres.

function toPg(sql) {
  let i = 0;
  let out = '';
  let inStr = false;
  for (let c = 0; c < sql.length; c++) {
    const ch = sql[c];
    if (ch === "'") inStr = !inStr;
    if (ch === '?' && !inStr) { out += '$' + (++i); continue; }
    out += ch;
  }
  return out;
}

export function makeDb(query, { pg = false } = {}) {
  const conv = pg ? toPg : (s) => s;
  return {
    async all(sql, params = []) {
      const r = await query(conv(sql), params);
      return r.rows;
    },
    async get(sql, params = []) {
      const r = await query(conv(sql), params);
      return r.rows[0] ?? null;
    },
    async run(sql, params = []) {
      const r = await query(conv(sql), params);
      return { changes: r.rowCount ?? 0 };
    },
    async exec(sql) {
      await query(sql, []);
    },
  };
}

export async function sqliteDb(file) {
  const { DatabaseSync } = await import('node:sqlite');
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = DELETE');
  raw.exec('PRAGMA foreign_keys = ON');
  const query = async (sql, params) => {
    const isRead = /^\s*(select|with|pragma)/i.test(sql);
    const stmt = raw.prepare(sql);
    if (isRead) return { rows: stmt.all(...params), rowCount: 0 };
    const info = stmt.run(...params);
    return { rows: [], rowCount: Number(info.changes ?? 0) };
  };
  return { db: makeDb(query, { pg: false }), close: async () => raw.close(), raw };
}

export async function pgDb(connectionString) {
  const pg = (await import('pg')).default;
  const pool = new pg.Pool({ connectionString, ssl: { rejectUnauthorized: false }, max: 5 });
  const query = async (sql, params) => {
    const res = await pool.query(sql, params);
    if (Array.isArray(res)) return { rows: res[res.length - 1].rows, rowCount: 0 };
    return { rows: res.rows, rowCount: res.rowCount ?? 0 };
  };
  return { db: makeDb(query, { pg: true }), close: async () => pool.end(), pool };
}

export async function pgliteDb(dir) {
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = new PGlite(dir);
  await lite.waitReady;
  const query = async (sql, params) => {
    const res = await lite.query(sql, params);
    if (Array.isArray(res)) {
      const last = res[res.length - 1] || { rows: [] };
      return { rows: last.rows || [], rowCount: 0 };
    }
    return { rows: res.rows || [], rowCount: res.affectedRows ?? 0 };
  };
  const db = makeDb(query, { pg: true });
  // pglite's query() refuses multiple statements; exec() runs them as a script.
  db.exec = (sql) => lite.exec(sql);
  return { db, close: async () => lite.close(), raw: lite };
}
