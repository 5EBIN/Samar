// Scores the OCR v2 eval (v2.eval.ts). Committed before any fix and not changed after its first run.
// Per image, against its ground-truth blocks (text blocks in reading order; QR and photo blocks have no text):
//   CER, WER     - edit distance over characters / words, on the shown text ("clean") and on the text before the
//                  clean-up step ("raw"); markers [QR], [photo], [unreadable] are removed first, whitespace collapsed.
//   order        - text blocks found in the output (by their first words, as layout-score.mjs) and how many are out
//                  of order (found minus the longest run already in order).
//   junk         - output lines of 4+ characters that match no ground-truth block (character error > 50% against
//                  every block): QR codes, photos and flipped text read as letters land here.
//   devOnEng     - output lines whose closest block is English-only but which contain Devanagari letters.
//   turned       - pages the tool turned (every page in the set is upright, so any turn is a flip).
//   qr, photo    - markers shown for QR codes and photos, against the number in the ground truth.
//   small        - whether the "too small" warning was shown.
//   OCR_V2_DIR=/tmp/ocr-v2 node scripts/ocr-eval/v2-score.mjs <tag> [<tag> ...] [--md out.md] [--json out.json]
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
const norm = s => s.normalize('NFC').replace(MARK, ' ').replace(/\s+/gu, ' ').trim();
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

export function scoreRow(p, row) {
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

const byId = new Map(man.pages.map(p => [p.id, p]));
const tags = args;
const all = {};
for (const tag of tags) {
  const data = JSON.parse(fs.readFileSync(path.join(root, `test-results/ocr-eval/v2-${tag}.json`), 'utf8'));
  all[tag] = data.rows.map(r => scoreRow(byId.get(r.id), r));
}
const pct = x => `${(x * 100).toFixed(1)}%`;
const lines = [`| Image | ${tags.map(t => `${t}: CER clean / raw · WER · order wrong/found · junk · dev-on-eng · turned · QR/photo · small · s`).join(' | ')} |`, `|---|${tags.map(() => '---').join('|')}|`];
for (const p of man.pages) {
  lines.push(`| ${p.id} | ${tags.map(t => { const s = all[t].find(x => x.id === p.id); if (!s) return ''; return `${pct(s.cer)} / ${pct(s.cerRaw)} · ${pct(s.wer)} · ${s.wrong}/${s.found} of ${s.total} · ${s.junk} · ${s.devOnEng} · ${s.turned} · ${s.qr}/${s.qrWant} ${s.photo}/${s.photoWant} · ${s.small ? 'yes' : 'no'} · ${(s.ms / 1000).toFixed(1)}`; }).join(' | ')} |`);
}
const groups = [...new Set(man.pages.map(p => p.type))];
const sum = (rs, k) => rs.reduce((a, r) => a + r[k], 0);
lines.push('', `| Group | ${tags.map(t => `${t}: CER clean / raw · WER · order wrong/found · junk · total s`).join(' | ')} |`, `|---|${tags.map(() => '---').join('|')}|`);
for (const g of [...groups, 'all']) lines.push(`| ${g} | ${tags.map(t => { const rs = all[t].filter(s => g === 'all' || s.type === g); return `${pct(sum(rs, 'cerE') / sum(rs, 'chars'))} / ${pct(sum(rs, 'cerRawE') / sum(rs, 'chars'))} · ${pct(sum(rs, 'werE') / sum(rs, 'words'))} · ${sum(rs, 'wrong')}/${sum(rs, 'found')} of ${sum(rs, 'total')} · ${sum(rs, 'junk')} · ${(sum(rs, 'ms') / 1000).toFixed(0)}`; }).join(' | ')} |`);
const md = lines.join('\n');
console.log(md);
if (mdOut) fs.writeFileSync(mdOut, md + '\n');
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(all, null, 1));
