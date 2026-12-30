import fs from 'node:fs';
const url = fs.readFileSync('.env.local','utf8').match(/DATABASE_URL=(.+)/)[1].trim().replace(/^["']|["']$/g,'');
const { default: pg } = await import('pg');
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await c.connect();
const { rows } = await c.query("SELECT id, title, kind, subject_id, storage_key, upstream, is_hidden FROM media ORDER BY kind, id");
fs.writeFileSync('/tmp/media.json', JSON.stringify(rows, null, 0));
console.log('rows', rows.length, 'with upstream', rows.filter(r=>r.upstream).length, 'with storage_key', rows.filter(r=>r.storage_key).length);
const byHost = {};
for (const r of rows) {
  const host = r.upstream ? new URL(r.upstream).host : '(local)';
  byHost[host] = byHost[host] || { n: 0, kinds: {} };
  byHost[host].n++;
  byHost[host].kinds[r.kind] = (byHost[host].kinds[r.kind]||0)+1;
}
console.log(JSON.stringify(byHost, null, 1));
await c.end();
