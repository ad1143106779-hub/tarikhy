import fs from 'node:fs';
const url = fs.readFileSync('.env.local','utf8').match(/DATABASE_URL=(.+)/)[1].trim().replace(/^["']|["']$/g,'');
const { default: pg } = await import('pg');
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await c.connect();
await c.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT');
const r = await c.query("SELECT column_name FROM information_schema.columns WHERE table_name='users' AND column_name='avatar'");
console.log('avatar column:', r.rows.length === 1);
await c.end();
