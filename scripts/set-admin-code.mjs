// يخزّن كود المسؤول مشفّر في app_settings. الكود بيتقرأ من stdin، مش من الأمر.
import { pbkdf2 } from 'node:crypto';
import fs from 'node:fs';
import pg from 'pg';

const env = fs.readFileSync('.env.local', 'utf8');
const m = env.match(/DATABASE_URL\s*=\s*"?([^"\n]+)"?/);
if (!m) { console.error('no DATABASE_URL'); process.exit(1); }

let raw = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) raw += chunk;
const code = raw.trim();
if (!code) { console.error('empty code'); process.exit(1); }

const ITER = 210000;
const salt = crypto.getRandomValues(new Uint8Array(16));
const bits = await new Promise((res, rej) => pbkdf2(code, Buffer.from(salt), ITER, 32, 'sha256', (e, k) => e ? rej(e) : res(k)));
const b64u = (u8) => Buffer.from(u8).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hash = `pbkdf2-sha256$${ITER}$${b64u(salt)}$${b64u(new Uint8Array(bits))}`;

const client = new pg.Client({ connectionString: m[1], ssl: { rejectUnauthorized: false } });
await client.connect();
await client.query('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
await client.query(
  `INSERT INTO app_settings (key, value) VALUES ($1,$2)
   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
  ['admin_code_hash', hash],
);
const check = await client.query("SELECT key, length(value) AS len FROM app_settings WHERE key='admin_code_hash'");
await client.end();
console.log('stored:', JSON.stringify(check.rows[0]), 'scheme: pbkdf2-sha256', 'iterations:', ITER);
