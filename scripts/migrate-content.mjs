// Imports the preserved content bank. Idempotent on both engines: rerunning
// updates rows by their original ids instead of duplicating them.

import fs from 'node:fs';
import path from 'node:path';
import { openDb, applySchema, ROOT } from './_db.mjs';

const { db, dialect } = await openDb();
await applySchema(db, dialect);

async function insertMany(db, table, columns, rows, conflictSql, batch = 80) {
  for (let i = 0; i < rows.length; i += batch) {
    const chunk = rows.slice(i, i + batch);
    const tuples = chunk.map(() => `(${columns.map(() => '?').join(',')})`).join(',');
    const params = chunk.flat();
    await db.run(`INSERT INTO ${table} (${columns.join(',')}) VALUES ${tuples} ${conflictSql}`, params);
  }
}

const content = JSON.parse(fs.readFileSync(process.env.CONTENT || path.join(ROOT, 'data', 'content.json'), 'utf8'));
const moved = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'media-moved.json'), 'utf8'));

const MEDIA_BASE = 'https://tarikhy-media.surge.sh';
const now = new Date().toISOString();
const baseName = (f) => String(f).split('?')[0].split('#')[0].split('/').pop();

function mediaUrl(kind, file) {
  const value = String(file || '');
  if (/^https?:/i.test(value)) {
    const name = baseName(value);
    if (moved[name]) return `https://${moved[name]}.surge.sh/videos/${name}`;
    return value;
  }
  return `${MEDIA_BASE}/${kind === 'video' ? 'videos' : 'books'}/${value}`;
}

const counts = { subjects: 0, exams: 0, questions: 0, books: 0, videos: 0, booksThatAreVideos: 0 };

{
  const rows = content.subjects.map((s, i) => [s.id, s.name || s.title || s.id, i, now]);
  await insertMany(db, 'subjects', ['id', 'title', 'sort_order', 'created_at'], rows,
    'ON CONFLICT (id) DO UPDATE SET title=excluded.title, sort_order=excluded.sort_order');
  counts.subjects = rows.length;
}

const examRows = [];
const questionRows = [];
for (let i = 0; i < content.exams.length; i++) {
  const e = content.exams[i];
  examRows.push([e.id, e.subject, e.title, e.subtitle || null, e.subtitle || null, e.pages || null, content.examMinutes || 60, content.passMark || 60, i, now]);
  counts.exams++;
  const qs = e.questions || [];
  for (let j = 0; j < qs.length; j++) {
    const q = qs[j];
    const kind = q.kind === 'tf' ? 'tf' : q.kind === 'blank' ? 'blank' : 'mcq';
    let options = [];
    let answerIndex = 0;
    let accept = [];
    if (kind === 'mcq') {
      options = q.options || [];
      answerIndex = Number.isInteger(q.answer) ? q.answer : 0;
    } else if (kind === 'tf') {
      options = ['صح', 'خطأ'];
      answerIndex = q.answer === true || q.answer === 'true' ? 0 : 1;
    } else {
      accept = Array.isArray(q.accept) ? q.accept : [];
    }
    questionRows.push([q.id, e.id, q.prompt, kind, JSON.stringify(options), answerIndex, JSON.stringify(accept), q.display || null, q.note || null, j]);
    counts.questions++;
  }
}

await insertMany(db, 'exams',
  ['id', 'subject_id', 'title', 'description', 'subtitle', 'pages', 'duration_minutes', 'pass_score', 'sort_order', 'created_at'],
  examRows,
  `ON CONFLICT (id) DO UPDATE SET subject_id=excluded.subject_id, title=excluded.title, subtitle=excluded.subtitle,
   pages=excluded.pages, duration_minutes=excluded.duration_minutes, sort_order=excluded.sort_order`);

await insertMany(db, 'questions',
  ['id', 'exam_id', 'prompt', 'kind', 'options', 'answer_index', 'accept', 'display', 'note', 'sort_order'],
  questionRows,
  `ON CONFLICT (id) DO UPDATE SET exam_id=excluded.exam_id, prompt=excluded.prompt, kind=excluded.kind,
   options=excluded.options, answer_index=excluded.answer_index, accept=excluded.accept,
   display=excluded.display, note=excluded.note, sort_order=excluded.sort_order`, 60);

const mediaRows = [];
for (let i = 0; i < content.books.length; i++) {
  const b = content.books[i];
  const isVideo = /\.(mp4|webm|m4v)$/i.test(String(b.file || ''));
  if (isVideo) counts.booksThatAreVideos++;
  const kind = isVideo ? 'video' : 'book';
  const id = `bk_${i + 1}_${baseName(b.file).replace(/[^\w.]/g, '_')}`;
  mediaRows.push([id, b.title, kind, `legacy/${baseName(b.file)}`, mediaUrl(kind, b.file), isVideo ? 'video/mp4' : 'application/pdf', b.subject || null, i, now]);
  if (isVideo) counts.videos++; else counts.books++;
}

for (let i = 0; i < content.videos.length; i++) {
  const v = content.videos[i];
  const id = `vd_${i + 1}_${baseName(v.file).replace(/[^\w.]/g, '_')}`;
  mediaRows.push([id, v.title, 'video', `legacy/${baseName(v.file)}`, mediaUrl('video', v.file), 'video/mp4', v.subject || null, 100 + i, now]);
  counts.videos++;
}

await insertMany(db, 'media',
  ['id', 'title', 'kind', 'storage_key', 'upstream', 'mime', 'subject_id', 'sort_order', 'created_at'],
  mediaRows,
  `ON CONFLICT (id) DO UPDATE SET title=excluded.title, kind=excluded.kind, storage_key=excluded.storage_key,
   upstream=excluded.upstream, subject_id=excluded.subject_id, sort_order=excluded.sort_order`);

const totals = {
  dialect,
  subjects: (await db.get('SELECT CAST(COUNT(*) AS INTEGER) n FROM subjects')).n,
  exams: (await db.get('SELECT CAST(COUNT(*) AS INTEGER) n FROM exams')).n,
  questions: (await db.get('SELECT CAST(COUNT(*) AS INTEGER) n FROM questions')).n,
  media: (await db.get('SELECT CAST(COUNT(*) AS INTEGER) n FROM media')).n,
  books: (await db.get('SELECT CAST(COUNT(*) AS INTEGER) n FROM media WHERE kind = ?', ['book'])).n,
  videos: (await db.get('SELECT CAST(COUNT(*) AS INTEGER) n FROM media WHERE kind = ?', ['video'])).n,
};
console.log('imported', JSON.stringify(counts));
console.log('in database', JSON.stringify(totals));
process.exit(0);
