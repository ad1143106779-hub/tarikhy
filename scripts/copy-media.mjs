// Copies the books and videos off the public surge hosts into local storage and
// clears the upstream URL, so the files stop being publicly fetchable.
// Usage: node scripts/copy-media.mjs [--limit N] [--kind book|video]

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(import.meta.dirname, '..');
const DB_PATH = process.env.DB_PATH || path.join(ROOT, 'data', 'tarikhy.db');
const MEDIA_DIR = process.env.MEDIA_DIR || path.join(ROOT, 'data', 'media');
const args = process.argv.slice(2);
const limitArg = args.indexOf('--limit');
const limit = limitArg >= 0 ? Number(args[limitArg + 1]) : Infinity;
const kindArg = args.indexOf('--kind');
const kind = kindArg >= 0 ? args[kindArg + 1] : null;

const db = new DatabaseSync(DB_PATH);
const rows = db.prepare(`SELECT id, title, kind, storage_key, upstream FROM media WHERE upstream IS NOT NULL ${kind ? "AND kind = ?" : ''} ORDER BY kind, sort_order`).all(...(kind ? [kind] : []));

let done = 0, skipped = 0, failed = 0, bytes = 0;
for (const row of rows) {
  if (done >= limit) break;
  const target = path.join(MEDIA_DIR, row.storage_key);
  if (fs.existsSync(target) && fs.statSync(target).size > 0) {
    const size = fs.statSync(target).size;
    db.prepare('UPDATE media SET upstream = NULL, bytes = ? WHERE id = ?').run(size, row.id);
    skipped++;
    continue;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    const res = await fetch(row.upstream);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 10000) throw new Error('suspiciously small (' + buf.length + ' bytes)');
    fs.writeFileSync(target, buf);
    db.prepare('UPDATE media SET upstream = NULL, bytes = ? WHERE id = ?').run(buf.length, row.id);
    bytes += buf.length;
    done++;
    console.log(`ok ${row.kind} ${row.title} ${(buf.length / 1048576).toFixed(1)}MB`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${row.kind} ${row.title}: ${err.message}`);
  }
}
console.log(JSON.stringify({ copied: done, alreadyLocal: skipped, failed, megabytes: Math.round(bytes / 1048576) }));
