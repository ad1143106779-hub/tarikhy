// Node adapter: HTTP in, SQLite + filesystem out. The API itself lives in
// src/app.js and knows nothing about Node.

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { sqliteDb, pgDb, pgliteDb } from '../src/db.js';
import { handle } from '../src/app.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const MEDIA_DIR = process.env.MEDIA_DIR || path.join(DATA_DIR, 'media');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'tarikhy.db');
const PORT = Number(process.env.PORT || 8080);

try {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  await fsp.mkdir(MEDIA_DIR, { recursive: true });
} catch (err) {
  // Read-only filesystem (some PaaS runtimes): the app only needs this for
  // local media copies and the generated secret, and both are optional.
  console.warn('data dirs not writable:', err.message);
}

function loadSecret() {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  const file = path.join(DATA_DIR, 'secret.key');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  const secret = Buffer.from(bytes).toString('base64');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

// Engine: Postgres when DATABASE_URL is set (the deployment), embedded Postgres
// for local testing (PGLITE_DIR), SQLite otherwise.
let dbHandle;
let dialect = 'sqlite';
if (process.env.DATABASE_URL) {
  dbHandle = await pgDb(process.env.DATABASE_URL);
  dialect = 'pg';
} else if (process.env.PGLITE_DIR) {
  dbHandle = await pgliteDb(process.env.PGLITE_DIR);
  dialect = 'pg';
} else {
  dbHandle = await sqliteDb(DB_PATH);
}
const db = dbHandle.db;
const schemaFile = dialect === 'pg' ? 'schema.pg.sql' : 'schema.sql';
await db.exec(fs.readFileSync(path.join(ROOT, 'src', schemaFile), 'utf8'));
// Columns added after the first release. Safe to run every boot.
for (const stmt of [
  'ALTER TABLE users ADD COLUMN totp_secret TEXT',
  'ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE audit_log ADD COLUMN user_agent TEXT',
]) {
  try { await db.exec(stmt); } catch { /* already there */ }
}

const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; media-src 'self'; frame-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'permissions-policy': 'geolocation=(), microphone=(), camera=()',
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
};

const files = {
  async open(key, { range, upstream } = {}) {
    const safe = String(key).replace(/\.\./g, '');
    const local = path.join(MEDIA_DIR, safe);
    if (fs.existsSync(local)) {
      const stat = await fsp.stat(local);
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range);
        if (m) {
          const start = m[1] ? Number(m[1]) : 0;
          const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
          if (start <= end) {
            return {
              body: Readable.toWeb(fs.createReadStream(local, { start, end })),
              status: 206,
              length: end - start + 1,
              contentRange: `bytes ${start}-${end}/${stat.size}`,
            };
          }
        }
      }
      return { body: Readable.toWeb(fs.createReadStream(local)), status: 200, length: stat.size };
    }
    if (upstream) {
      const resp = await fetch(upstream, { headers: range ? { range } : {} });
      if (!resp.ok && resp.status !== 206) return null;
      return {
        body: resp.body,
        status: resp.status,
        length: resp.headers.get('content-length') ? Number(resp.headers.get('content-length')) : null,
        contentRange: resp.headers.get('content-range') || null,
      };
    }
    return null;
  },
  async put(key, bytes, mime) {
    const safe = String(key).replace(/\.\./g, '');
    const target = path.join(MEDIA_DIR, safe);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, bytes);
    return { key: safe, mime };
  },
};

const env = {
  db,
  files,
  SECRET: loadSecret(),
  SETUP_TOKEN: process.env.SETUP_TOKEN || '',
  ALERTS_TOKEN: process.env.ALERTS_TOKEN || '',
};

async function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const target = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  let filePath = target;
  try {
    const stat = await fsp.stat(filePath);
    if (stat.isDirectory()) filePath = path.join(filePath, 'index.html');
  } catch {
    // SPA fallback: unknown paths render the app shell.
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }
  try {
    const data = await fsp.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const isHtml = ext === '.html';
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'content-type': MIME[ext] || 'application/octet-stream',
      'content-length': data.length,
      'cache-control': isHtml ? 'no-store' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const MAINTENANCE_ON = fs.existsSync(path.join(PUBLIC_DIR, 'maintenance.on'));
if (MAINTENANCE_ON) console.log('maintenance mode ON');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/media/')) {
      // وضع الصيانة: ملف واحد في public يشغّله، ومن غيره الموقع راجع طبيعي
      const isPreview = url.pathname === '/preview' || url.pathname.startsWith('/preview/');
      const isAsset = /\.(css|js|mjs|woff2?|ttf|png|jpe?g|webp|svg|ico|mp4|webm|json|webmanifest)$/i.test(url.pathname);
      if (MAINTENANCE_ON && !isPreview && !isAsset) {
        const page = await fsp.readFile(path.join(PUBLIC_DIR, 'maintenance.html'));
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'content-type': 'text/html; charset=utf-8',
          'content-length': page.length,
          'cache-control': 'no-store',
          'retry-after': '600',
        });
        return res.end(req.method === 'HEAD' ? undefined : page);
      }
      return await serveStatic(req, res, url);
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
      else headers.set(k, String(v));
    }
    const init = { method: req.method, headers };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      init.body = Readable.toWeb(req);
      init.duplex = 'half';
    }
    const request = new Request(url.toString(), init);
    const response = await handle(request, env);
    const outHeaders = { ...SECURITY_HEADERS };
    for (const [k, v] of response.headers) {
      if (k.toLowerCase() === 'set-cookie') continue;
      outHeaders[k] = v;
    }
    const cookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
    if (cookies.length) outHeaders['set-cookie'] = cookies;
    res.writeHead(response.status, outHeaders);
    if (response.body && req.method !== 'HEAD') {
      Readable.fromWeb(response.body).pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    console.error('adapter error', err);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('خطأ في السيرفر');
  }
});

server.listen(PORT, () => {
  console.log(`Tarikhy v2 listening on http://localhost:${PORT}`);
  console.log(`db ${dialect}${dialect === 'sqlite' ? ' ' + DB_PATH : ''}`);
});
