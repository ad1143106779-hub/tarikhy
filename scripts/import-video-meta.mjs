// يجيب وصف الفيديوهات وأحجامها من بنك المنصة القديم + قائمة الأحجام، ويحدّث جدول media
import fs from 'node:fs';
import pg from 'pg';

const env = fs.readFileSync('.env.local', 'utf8');
const m = env.match(/DATABASE_URL\s*=\s*"?([^"\n]+)"?/);
const old = fs.readFileSync('/tmp/oldsite/app.js', 'utf8');

// بنك الفيديوهات القديم: title/meta/file
const start = old.indexOf('const VIDEOS = [');
const end = old.indexOf('];', start);
const block = old.slice(start, end);
const entries = [...block.matchAll(/title:\s*'([^']*)',\s*meta:\s*'([^']*)',\s*file:\s*'([^']*)'/g)]
  .map((r) => ({ title: r[1], meta: r[2], file: r[3] }));

const sizes = JSON.parse(fs.readFileSync('/tmp/media-sized.json', 'utf8'));
const sizeFor = (file) => {
  const base = String(file).split('/').pop();
  const hit = sizes.find((x) => String(x.storage_key || x.upstream || '').split('/').pop() === base);
  if (!hit) return 0;
  if (hit.status && hit.status !== 200 && hit.status !== 206) return 0;
  return Number(hit.size || 0);
};

const client = new pg.Client({ connectionString: m[1], ssl: { rejectUnauthorized: false } });
await client.connect();
await client.query('ALTER TABLE media ADD COLUMN IF NOT EXISTS meta TEXT');
let updated = 0, sized = 0;
for (const e of entries) {
  const base = e.file.split('/').pop();
  const r = await client.query(
    "UPDATE media SET meta = $1 WHERE kind='video' AND (storage_key LIKE $2 OR upstream LIKE $3)",
    [e.meta, `%${base}`, `%${base}`],
  );
  updated += r.rowCount;
  const bytes = sizeFor(e.file);
  if (bytes) {
    const s = await client.query(
      "UPDATE media SET bytes = $1 WHERE kind='video' AND (storage_key LIKE $2 OR upstream LIKE $3)",
      [bytes, `%${base}`, `%${base}`],
    );
    sized += s.rowCount;
  }
}
const check = await client.query("SELECT count(*) FILTER (WHERE meta IS NOT NULL) AS with_meta, count(*) FILTER (WHERE bytes > 0) AS with_size FROM media WHERE kind='video'");
await client.end();
console.log('entries', entries.length, 'meta rows touched', updated, 'size rows touched', sized, JSON.stringify(check.rows[0]));
