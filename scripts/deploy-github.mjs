// Publishes the app to a GitHub repository through the API, so no git client and
// no interactive sign-in are needed. Usage:
//   GITHUB_TOKEN=ghp_... node scripts/deploy-github.mjs <owner> <repo> [private]
import fs from 'node:fs';
import path from 'node:path';

const TOKEN = process.env.GITHUB_TOKEN;
const owner = process.argv[2];
const repo = process.argv[3];
const isPrivate = process.argv[4] === 'private';
if (!TOKEN || !owner || !repo) {
  console.error('usage: GITHUB_TOKEN=... node scripts/deploy-github.mjs <owner> <repo> [private]');
  process.exit(2);
}
const ROOT = path.resolve(import.meta.dirname, '..');
const API = 'https://api.github.com';

async function gh(method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: {
      authorization: `Bearer ${TOKEN}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'tarikhy-deploy',
      'x-github-api-version': '2022-11-28',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok && res.status !== 422) {
    throw new Error(`${method} ${url} -> ${res.status} ${text.slice(0, 300)}`);
  }
  return { status: res.status, data };
}

const me = await gh('GET', '/user');
console.log('authenticated as', me.data.login);

const created = await gh('POST', '/user/repos', {
  name: repo,
  private: isPrivate,
  description: 'منصة تاريخي — امتحانات ومحاضرات',
  auto_init: false,
});
console.log('repo', created.status === 201 ? 'created' : 'exists', `${owner}/${repo}`);

const SKIP_DIRS = new Set(['node_modules', '.git', 'data', 'backups', 'downloads', 'test']);
const SKIP_FILES = new Set(['.env.local']);
const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(full);
      continue;
    }
    if (SKIP_FILES.has(entry.name) || entry.name.endsWith('.db') || entry.name.endsWith('.db-wal') || entry.name.endsWith('.db-shm')) continue;
    files.push(rel);
  }
}
walk(ROOT);

let ok = 0;
for (const rel of files) {
  const content = fs.readFileSync(path.join(ROOT, rel)).toString('base64');
  const apiPath = `/repos/${owner}/${repo}/contents/${encodeURIComponent(rel).replace(/%2F/g, '/')}`;
  let sha;
  try {
    const existing = await gh('GET', `${apiPath}?ref=main`);
    if (existing.data && existing.data.sha) sha = existing.data.sha;
  } catch { /* new file */ }
  const res = await gh('PUT', apiPath, {
    message: `update ${rel}`,
    content,
    branch: 'main',
    ...(sha ? { sha } : {}),
  });
  if (res.status === 201 || res.status === 200) ok++;
  else console.log('skip', rel, res.status);
}
console.log(`uploaded ${ok}/${files.length} files`);
console.log(`https://github.com/${owner}/${repo}`);
