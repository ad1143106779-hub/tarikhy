import fs from 'node:fs';

const file = process.argv[2] || '/downloads/app-06a42e68.js';
const src = fs.readFileSync(file, 'utf8');

function extractConst(name) {
  const start = src.indexOf(`const ${name} = `);
  if (start < 0) throw new Error(`missing ${name}`);
  let i = start + `const ${name} = `.length;
  const open = src[i];
  const close = open === '[' ? ']' : open === '{' ? '}' : null;
  if (!close) {
    const nl = src.indexOf('\n', i);
    return new Function(`return (${src.slice(i, nl).replace(/;\s*$/, '')})`)();
  }
  let depth = 0, inStr = false, esc = false, quote = '';
  for (; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === quote) inStr = false;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { inStr = true; quote = c; continue; }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) { i++; break; } }
  }
  const slice = src.slice(start + `const ${name} = `.length, i);
  try { return JSON.parse(slice); } catch { return new Function(`return (${slice})`)(); }
}

const out = {
  exams: extractConst('EXAMS'),
  subjects: extractConst('SUBJECTS'),
  books: extractConst('BOOKS'),
  videos: extractConst('VIDEOS'),
  passMark: extractConst('PASS_MARK'),
  examMinutes: extractConst('EXAM_MINUTES'),
};

fs.writeFileSync('data/content.json', JSON.stringify(out, null, 1));

const qs = out.exams.flatMap((e) => e.questions || []);
const byKind = {};
for (const q of qs) byKind[q.kind] = (byKind[q.kind] || 0) + 1;
console.log('subjects', out.subjects.length, JSON.stringify(out.subjects));
console.log('exams', out.exams.length);
console.log('questions', qs.length, JSON.stringify(byKind));
console.log('books', out.books.length, 'videos', out.videos.length);
console.log('passMark', JSON.stringify(out.passMark), 'examMinutes', JSON.stringify(out.examMinutes));
console.log('--- exam keys ---', JSON.stringify(Object.keys(out.exams[0])));
console.log('--- exam sample ---', JSON.stringify({ ...out.exams[0], questions: undefined }));
console.log('--- subject ids in exams ---', JSON.stringify([...new Set(out.exams.map((e) => e.subject))]));
console.log('--- question kinds sample ---');
for (const k of Object.keys(byKind)) {
  const q = qs.find((x) => x.kind === k);
  console.log(k, JSON.stringify(q).slice(0, 400));
}
console.log('--- books sample ---', JSON.stringify(out.books.slice(0, 3), null, 1));
console.log('--- videos sample ---', JSON.stringify(out.videos.slice(0, 3), null, 1));
