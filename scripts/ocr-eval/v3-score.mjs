// Scores OCR eval v3 (v3.eval.ts; Sebin 12-16, router vs pure PaddleOCR, Part 4). The v2 scorer's measures, unchanged
// (copied from v2-score.mjs, which stays as it was), plus:
//   id, idNote   - each made-up 12-digit ID number in the ground truth read exactly (spaces aside), and its check note
//                  right: no note when read right, a "check digit doesn't match" note when read wrong.
//   orderAcc     - share of found text blocks in order (1 - wrong / found).
//   mb           - peak memory of the eval process while the page was read (MB).
//   route, kept, paddle - the router's route, which read was kept, and whether PaddleOCR was needed.
// Page types: single, twocol, form, receipt, photo, idcard (ID sheets, cards, the masked card, the phone photos of cards),
// small (images 320 px wide or less, also counted in their own type), pdf.
//   OCR_V2_DIR=/tmp/ocr-v2 node scripts/ocr-eval/v3-score.mjs <tag> [<tag> ...] [--md out.md] [--json out.json]
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.env.OCR_V2_DIR ?? '/tmp/ocr-v2';
const root = path.resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const mdOut = opt('--md'), jsonOut = opt('--json');
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const DEV = /[ऀ-ॿ]/;
const MARK = /\[(QR|photo|unreadable)\]/gi;
// The ID check notes (idcheck.ts: "(may be …)", "(check digit doesn't match; may be …)") are added on purpose and are
// scored on their own (ID right, notes right), so like the markers they are taken out before the CER.
const NOTE = /\((?:check digit doesn't match; )?may be [^)]*\)/gu;
const norm = s => s.normalize('NFC').replace(NOTE, ' ').replace(MARK, ' ').replace(/\s+/gu, ' ').trim();
function dist(a, b) {
  const n = a.length, m = b.length; if (!n) return m; if (!m) return n;
  let prev = new Uint32Array(m + 1), cur = new Uint32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) { cur[0] = i; const ai = a[i - 1]; for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ai === b[j - 1] ? 0 : 1)); [prev, cur] = [cur, prev]; }
  return prev[m];
}
const words = s => s.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().toLowerCase().split(' ').filter(Boolean);
/** As layout-score.mjs: where each block starts in the output's words (most of its first six words in a row), or -1. */
function blockPlaces(blocks, text) {
  const hw = words(text);
  return blocks.map(b => {
    const bw = words(b).slice(0, 6);
    let best = -1, score = 0;
    for (let i = 0; i < hw.length; i++) { let s = 0; for (let k = 0; k < bw.length; k++) if (hw[i + k] === bw[k]) s++; if (s > score) { score = s; best = i; } }
    return bw.length && score >= Math.min(3, bw.length) ? best : -1;
  });
}
/** Blocks found and blocks out of order (found minus the longest increasing run). */
function orderErrors(places) {
  const f = places.filter(p => p >= 0), tails = [];
  for (const x of f) { let lo = 0, hi = tails.length; while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] < x) lo = m + 1; else hi = m; } tails[lo] = x; }
  return { found: f.length, total: places.length, wrong: f.length - tails.length };
}
const cerOf = (ref, hyp) => { const r = Array.from(norm(ref)), h = Array.from(norm(hyp)); return { e: dist(r, h), n: r.length }; };
const werOf = (ref, hyp) => { const r = norm(ref).split(' ').filter(Boolean), h = norm(hyp).split(' ').filter(Boolean); return { e: dist(r, h), n: r.length }; };

function scoreRow(p, row) {
  const blocks = JSON.parse(fs.readFileSync(path.join(DIR, p.blocks), 'utf8'));
  const tb = blocks.filter(b => b.kind === 'text');
  const ref = tb.map(b => b.text).join('\n');
  const lines = (row.text || '').split('\n').map(l => norm(l)).filter(l => Array.from(l).length >= 4);
  let junk = 0, devOnEng = 0;
  for (const l of lines) {
    let best = Infinity, bb = null;
    for (const b of tb) { const t = norm(b.text); const d = dist(Array.from(l), Array.from(t)) / Math.max(1, Array.from(l).length); if (d < best) { best = d; bb = b; } }
    // A line may hold several short blocks (a label and its value): also compare it with the reference as a whole.
    const whole = norm(ref);
    if (best > 0.5 && !whole.includes(l)) { const words = l.split(' '); const hit = words.filter(w => whole.includes(w)).length / words.length; if (hit < 0.5) junk++; }
    if (bb && bb.script === 'eng' && DEV.test(l) && best <= 0.8) devOnEng++;
  }
  const c = cerOf(ref, row.text || ''), cr = cerOf(ref, row.raw ?? row.text ?? ''), w = werOf(ref, row.text || ''), wr = werOf(ref, row.raw ?? row.text ?? '');
  const ord = orderErrors(blockPlaces(tb.map(b => b.text), row.text || ''));
  const count = (re) => ((row.text || '').match(re) ?? []).length;
  return {
    id: row.id, type: p.type, width: p.width ?? null, ms: row.ms,
    cer: c.e / Math.max(1, c.n), cerRaw: cr.e / Math.max(1, cr.n), wer: w.e / Math.max(1, w.n), werRaw: wr.e / Math.max(1, wr.n), chars: c.n, cerE: c.e, cerRawE: cr.e, words: w.n, werE: w.e, werRawE: wr.e,
    found: ord.found, total: ord.total, wrong: ord.wrong, junk, devOnEng, turned: Number(row.stats?.turned ?? 0),
    qr: count(/\[QR\]/g), qrWant: blocks.filter(b => b.kind === 'qr').length, photo: count(/\[photo\]/gi), photoWant: blocks.filter(b => b.kind === 'photo').length,
    small: /too small/i.test(row.message || ''), path: row.stats?.path ?? row.debug?.path ?? null, kind: row.kind,
  };
}


const ID = /\b(\d{4}) (\d{4}) (\d{4})\b/g;
function idScore(p, row) {
  const blocks = JSON.parse(fs.readFileSync(path.join(DIR, p.blocks), 'utf8'));
  const want = blocks.filter(b => b.kind === 'text').flatMap(b => [...b.text.matchAll(ID)].map(m => m[1] + m[2] + m[3]));
  const text = row.text || '', flat = text.replace(/[ \t]/g, '');
  let ok = 0, noteOk = 0;
  for (const d of want) {
    const right = flat.includes(d);
    if (right) ok++;
    // The line that holds the number (or its last 4 digits, as read): a note there only when it was read wrong.
    const line = text.split('\n').find(l => l.replace(/[ \t]/g, '').includes(right ? d : d.slice(8))) ?? '';
    const note = /check digit doesn't match/.test(line);
    if (right ? !note : note) noteOk++;
  }
  return { ids: want.length, idOk: ok, idNoteOk: noteOk };
}
const typeOf = p => p.pdf ? 'pdf' : p.phone || p.type === 'idsheet' || p.type === 'card' || p.type === 'masked' ? 'idcard' : p.type;

const byId = new Map(man.pages.map(p => [p.id, p]));
const tags = args;
const all = {}, meta = {};
for (const tag of tags) {
  const data = JSON.parse(fs.readFileSync(path.join(root, `test-results/ocr-eval/v2-${tag}.json`), 'utf8'));
  meta[tag] = { mode: data.mode ?? 'current', pdfTotalMs: data.rows.find(r => r.pdfTotalMs)?.pdfTotalMs ?? null };
  all[tag] = data.rows.filter(r => byId.has(r.id)).map(r => {
    const p = byId.get(r.id), s = scoreRow(p, r), d = r.debug?.route ? r.debug : r.debug?.pages?.[0] ?? r.debug ?? {};
    return { ...s, type: typeOf(p), small: (p.width ?? 999) <= 320, warnSmall: s.small, mb: r.mb ?? null, ...idScore(p, r),
      orderAcc: s.found ? 1 - s.wrong / s.found : 0, unreadable: (r.text || '').includes('[unreadable]') ? 1 : 0,
      route: d.route ?? null, kept: d.kept ?? null, paddle: Array.isArray(d.tries) ? d.tries.some(t => t.path === 'paddle') : false, tries: d.tries ?? null };
  });
}
const pct = x => `${(x * 100).toFixed(1)}%`;
const lines = [`| Page | ${tags.map(t => `${t}: CER raw · order · QR/photo · ID (note) · s · MB${meta[t].mode === 'router' ? ' · route→kept' : ''}`).join(' | ')} |`, `|---|${tags.map(() => '---').join('|')}|`];
for (const p of man.pages) {
  if (!tags.some(t => all[t].find(x => x.id === p.id))) continue;
  lines.push(`| ${p.id} | ${tags.map(t => { const s = all[t].find(x => x.id === p.id); if (!s) return ''; return `${pct(s.cerRaw)} · ${s.found - s.wrong}/${s.total} · ${s.qr}/${s.qrWant} ${s.photo}/${s.photoWant} · ${s.ids ? `${s.idOk}/${s.ids} (${s.idNoteOk})` : '–'} · ${(s.ms / 1000).toFixed(1)} · ${s.mb ?? '–'}${meta[t].mode === 'router' ? ` · ${s.route}→${s.kept}` : ''}`; }).join(' | ')} |`);
}
const sum = (rs, k) => rs.reduce((a, r) => a + (r[k] ?? 0), 0);
const types = ['single', 'twocol', 'form', 'receipt', 'photo', 'idcard', 'small', 'pdf', 'all'];
lines.push('', `| Type | ${tags.map(t => `${t}: CER raw · order acc · QR+photo right · ID right (notes right) · s/page · peak MB${meta[t].mode === 'router' ? ' · PaddleOCR used' : ''}`).join(' | ')} |`, `|---|${tags.map(() => '---').join('|')}|`);
for (const g of types) lines.push(`| ${g} | ${tags.map(t => {
  const rs = all[t].filter(s => g === 'all' || (g === 'small' ? s.small : s.type === g)); if (!rs.length) return '';
  const marks = rs.filter(s => s.qr === s.qrWant && s.photo === s.photoWant).length;
  return `${pct(sum(rs, 'cerRawE') / Math.max(1, sum(rs, 'chars')))} · ${pct(sum(rs, 'found') ? 1 - sum(rs, 'wrong') / sum(rs, 'found') : 0)} · ${marks}/${rs.length} · ${sum(rs, 'ids') ? `${sum(rs, 'idOk')}/${sum(rs, 'ids')} (${sum(rs, 'idNoteOk')})` : '–'} · ${(sum(rs, 'ms') / rs.length / 1000).toFixed(2)} · ${Math.max(...rs.map(s => s.mb ?? 0)) || '–'}${meta[t].mode === 'router' ? ` · ${rs.filter(s => s.paddle).length}/${rs.length}` : ''}`;
}).join(' | ')} |`);
lines.push('', `| | ${tags.map(t => t).join(' | ')} |`, `|---|${tags.map(() => '---').join('|')}|`,
  `| 20-page PDF, total s | ${tags.map(t => meta[t].pdfTotalMs ? (meta[t].pdfTotalMs / 1000).toFixed(1) : '–').join(' | ')} |`,
  `| "[unreadable]" in any output | ${tags.map(t => sum(all[t], 'unreadable')).join(' | ')} |`,
  `| pages turned (all are upright) | ${tags.map(t => sum(all[t], 'turned')).join(' | ')} |`);
const md = lines.join('\n');
console.log(md);
if (mdOut) fs.writeFileSync(mdOut, md + '\n');
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ meta, rows: all }, null, 1));
