import fs from 'node:fs';
const url = fs.readFileSync('.env.local','utf8').match(/DATABASE_URL=(.+)/)[1].trim().replace(/^["']|["']$/g,'');
const { default: pg } = await import('pg');
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await c.connect();
const r = await c.query("SELECT split_part(regexp_replace(upstream,'^https?://',''),'/',1) AS host, count(*) FROM media GROUP BY 1 ORDER BY 2 DESC");
console.log(r.rows);
await c.end();
