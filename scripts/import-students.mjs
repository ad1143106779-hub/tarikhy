// Carries the class list over. Names only: no ciphers, no hashes. Each account
// gets password_hash='none' and must_reset=1, so it opens only with a one-time
// activation code the owner hands out.

import fs from 'node:fs';
import path from 'node:path';
import { openDb, applySchema, ROOT } from './_db.mjs';

const { db, dialect } = await openDb();
await applySchema(db, dialect);

const dumpPath = process.env.DUMP || '/downloads/events_full-787e43fd.json';
const rows = JSON.parse(fs.readFileSync(dumpPath, 'utf8'));

const norm = (s) => String(s || '')
  .replace(/[\u064B-\u0652\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا')
  .replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه')
  .replace(/\s+/g, ' ')
  .trim();

const EXCLUDE = new Set([
  norm('عادل علي'), norm('عادل علي فتحي'), norm('عادل علي فتحي احمد عبد الرسول'),
  norm('عبد الرحمن محمد طه عبد الوهاب'),
]);

const rawNames = rows
  .filter((r) => r.payload && r.payload.k === 'del-user' && r.payload.n)
  .map((r) => String(r.payload.n).trim());

const uniq = new Map();
for (const name of rawNames) {
  const key = norm(name);
  if (EXCLUDE.has(key)) continue;
  const prev = uniq.get(key);
  if (!prev || name.length > prev.length) uniq.set(key, name);
}

const merged = [];
const keys = [...uniq.keys()];
const used = new Set();
for (const key of keys) {
  if (used.has(key)) continue;
  const group = [key];
  used.add(key);
  for (const other of keys) {
    if (used.has(other)) continue;
    if (other.startsWith(key + ' ') || key.startsWith(other + ' ')) {
      group.push(other);
      used.add(other);
    }
  }
  const display = group.map((k) => uniq.get(k)).sort((a, b) => b.length - a.length)[0];
  merged.push({ display, variants: group.map((k) => uniq.get(k)) });
}

const now = new Date().toISOString();
const existing = new Set((await db.all("SELECT name FROM users WHERE role='student'")).map((r) => norm(r.name)));
const plan = [];
let created = 0;
let skipped = 0;

for (let i = 0; i < merged.length; i++) {
  const m = merged[i];
  if (existing.has(norm(m.display))) { skipped++; continue; }
  const username = `s${String(i + 1).padStart(2, '0')}`;
  const clash = await db.get('SELECT id FROM users WHERE username = ?', [username]);
  const finalUsername = clash ? `${username}x` : username;
  await db.run(
    "INSERT INTO users (id,name,username,role,status,must_reset,password_hash,password_changed_at,created_at) VALUES (?,?,?,'student','active',1,'none',?,?) ON CONFLICT (id) DO NOTHING",
    [`u_imp_${i + 1}`, m.display, finalUsername, now, now],
  );
  plan.push({ name: m.display, username: finalUsername, variants: m.variants });
  created++;
}

const results = rows.filter((r) => r.payload && !r.payload.k && r.payload.e && typeof r.payload.s === 'number');
let importedResults = 0;
const students = await db.all("SELECT id, name FROM users WHERE role='student'");
for (const r of results) {
  const name = norm(r.payload.n);
  const student = students.find((u) => norm(u.name) === name || norm(u.name).startsWith(name + ' ') || name.startsWith(norm(u.name) + ' '));
  if (!student) continue;
  const exam = await db.get('SELECT id FROM exams WHERE id = ?', [String(r.payload.e)]);
  if (!exam) continue;
  const total = (await db.get('SELECT CAST(COUNT(*) AS INTEGER) n FROM questions WHERE exam_id = ?', [exam.id])).n || 1;
  const percent = Number(r.payload.s);
  const score = Math.round((percent / 100) * total);
  const when = new Date(r.created_at).toISOString();
  await db.run(
    `INSERT INTO attempts (id,user_id,exam_id,started_at,submitted_at,score,total,answers,status,overtime)
     VALUES (?,?,?,?,?,?,?,?,'submitted',0) ON CONFLICT (id) DO NOTHING`,
    [`a_legacy_${r.id}`, student.id, exam.id, when, when, score, total, JSON.stringify({ _imported: { source_id: r.payload._id, legacy_percent: percent } })],
  );
  importedResults++;
}

console.log(JSON.stringify({
  dialect,
  rawRows: rawNames.length,
  distinctNames: uniq.size,
  accountsCreated: created,
  alreadyThere: skipped,
  legacyResults: importedResults,
  plan,
}, null, 1));
process.exit(0);
