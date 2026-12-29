import fs from 'node:fs';
import path from 'node:path';
import { sqliteDb, pgDb, pgliteDb } from '../src/db.js';

export const ROOT = path.resolve(import.meta.dirname, '..');

export async function openDb() {
  if (process.env.DATABASE_URL) {
    const h = await pgDb(process.env.DATABASE_URL);
    return { ...h, dialect: 'pg' };
  }
  if (process.env.PGLITE_DIR) {
    const h = await pgliteDb(process.env.PGLITE_DIR);
    return { ...h, dialect: 'pg' };
  }
  const h = await sqliteDb(process.env.DB_PATH || path.join(ROOT, 'data', 'tarikhy.db'));
  return { ...h, dialect: 'sqlite' };
}

export async function applySchema(db, dialect) {
  const file = path.join(ROOT, 'src', dialect === 'pg' ? 'schema.pg.sql' : 'schema.sql');
  await db.exec(fs.readFileSync(file, 'utf8'));
}
