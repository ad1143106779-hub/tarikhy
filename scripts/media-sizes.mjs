import fs from 'node:fs';
const rows = JSON.parse(fs.readFileSync('/tmp/media.json','utf8'));
const out = new Array(rows.length);
async function one(i) {
  const r = rows[i];
  if (!r.upstream) { out[i] = { ...r, size: null, status: 'local' }; return; }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(r.upstream, { method: 'GET', headers: { range: 'bytes=0-0' }, redirect: 'follow', signal: ctrl.signal });
    const cr = res.headers.get('content-range');
    const len = cr ? Number(cr.split('/')[1]) : Number(res.headers.get('content-length')||0);
    out[i] = { ...r, status: res.status, size: len, type: res.headers.get('content-type') };
    try { await res.body?.cancel(); } catch {}
  } catch (e) {
    out[i] = { ...r, status: 'ERR', size: null, type: String(e).slice(0,50) };
  } finally { clearTimeout(t); }
}
let idx = 0;
await Promise.all(Array.from({length: 10}, async () => { while (idx < rows.length) { const i = idx++; await one(i); } }));
fs.writeFileSync('/tmp/media-sized.json', JSON.stringify(out));
const agg = {};
for (const r of out) {
  const host = r.upstream ? new URL(r.upstream).host : '(local)';
  agg[host] = agg[host] || { files: 0, bytes: 0, kinds: {}, bad: 0 };
  agg[host].files++; agg[host].bytes += r.size || 0; agg[host].kinds[r.kind] = (agg[host].kinds[r.kind]||0)+1;
  if (r.status !== 206 && r.status !== 200) agg[host].bad++;
}
for (const [h,v] of Object.entries(agg)) console.log(h.padEnd(26), 'files', String(v.files).padStart(3), (v.bytes/1048576).toFixed(1).padStart(7)+'MB', JSON.stringify(v.kinds), 'bad:'+v.bad);
const abdo = out.filter(r=>r.upstream && /abdo-videos/.test(r.upstream));
console.log('ABDO', abdo.length, 'files', (abdo.reduce((s,r)=>s+(r.size||0),0)/1048576).toFixed(1)+'MB');
for (const r of abdo) console.log(' -', r.id, '|', String(r.title).slice(0,38), '|', r.size?(r.size/1048576).toFixed(1)+'MB':'-', '|', r.status, r.type);
console.log('TOTAL', (out.reduce((s,r)=>s+(r.size||0),0)/1048576).toFixed(1)+'MB');
