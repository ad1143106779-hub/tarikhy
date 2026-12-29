// Empties the database. Postgres: drops and recreates the public schema.
// SQLite: deletes the file. Refuses to run without --yes.
import fs from 'node:fs';
import path from 'node:path';
import { openDb, ROOT } from './_db.mjs';

if (!process.argv.includes('--yes')) {
  console.error('refusing to wipe without --yes');
  process.exit(2);
}
if (!process.env.DATABASE_URL && !process.env.PGLITE_DIR) {
  const file = process.env.DB_PATH || path.join(ROOT, 'data', 'tarikhy.db');
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(file + suffix)) fs.unlinkSync(file + suffix);
  }
  console.log('sqlite database deleted');
  process.exit(0);
}
const { db, dialect, close } = await openDb();
await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
console.log(`${dialect} schema dropped and recreated`);
if (close) await close();
process.exit(0);
