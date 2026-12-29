// One-command backup: a consistent SQLite copy plus a manifest of the media
// files, written to /workspace/backups/<timestamp>/.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(import.meta.dirname, '..');
const DB_PATH = process.env.DB_PATH || path.join(ROOT, 'data', 'tarikhy.db');
const MEDIA_DIR = process.env.MEDIA_DIR || path.join(ROOT, 'data', 'media');
const OUT_ROOT = process.env.BACKUP_DIR || path.join(ROOT, 'backups');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dir = path.join(OUT_ROOT, stamp);
fs.mkdirSync(dir, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`VACUUM INTO '${path.join(dir, 'tarikhy.db')}'`);

const rows = db.prepare('SELECT id, title, kind, storage_key, bytes, upstream FROM media').all();
fs.writeFileSync(path.join(dir, 'media-manifest.json'), JSON.stringify(rows, null, 1));

const counts = {
  users: db.prepare('SELECT COUNT(*) n FROM users').get().n,
  subjects: db.prepare('SELECT COUNT(*) n FROM subjects').get().n,
  exams: db.prepare('SELECT COUNT(*) n FROM exams').get().n,
  questions: db.prepare('SELECT COUNT(*) n FROM questions').get().n,
  attempts: db.prepare('SELECT COUNT(*) n FROM attempts').get().n,
  media: rows.length,
  localMedia: rows.filter((r) => fs.existsSync(path.join(MEDIA_DIR, r.storage_key))).length,
};
fs.writeFileSync(path.join(dir, 'counts.json'), JSON.stringify(counts, null, 1));
console.log('backup written to', dir);
console.log(JSON.stringify(counts));
