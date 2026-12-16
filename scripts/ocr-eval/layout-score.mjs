// Scores the layout benchmark (layout.eval.ts): CER and words missed against each page's ground truth (as score.mjs),
// and reading-order errors. A block of the ground truth is found in the output by its first words (the place where
// most of its first six words follow in a row, at least three); blocks out of order = blocks found minus the longest
// run of them already in order (the fewest blocks that would have to move). Blocks not found count separately.
//   OCR_LAYOUT_DIR=/tmp/ocr-layout node scripts/ocr-eval/layout-score.mjs <tag> [--md out.md]
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.env.OCR_LAYOUT_DIR ?? '/tmp/ocr-layout';
const root = path.resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const mdAt = args.indexOf('--md'); const mdOut = mdAt >= 0 ? args.splice(mdAt, 2)[1] : null;
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const byId = new Map(man.pages.map(p => [p.id, p]));
const norm = s => s.normalize('NFC').replace(/\s+/gu, ' ').trim();
function dist(a, b) {
  const n = a.length, m = b.length; if (!n) return m; if (!m) return n;
  let prev = new Uint32Array(m + 1), cur = new Uint32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) { cur[0] = i; const ai = a[i - 1]; for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ai === b[j - 1] ? 0 : 1)); [prev, cur] = [cur, prev]; }
  return prev[m];
}
/** As bench-score.mjs: character edit distance, and reference words found nowhere in the output (order-free). */
function rates(ref, hyp) {
  const r = norm(ref), h = norm(hyp), rw = r.split(' '), hw = h ? h.split(' ') : [];
  const bag = new Map(); for (const w of hw) bag.set(w, (bag.get(w) ?? 0) + 1);
  let missed = 0; for (const w of rw) { const n = bag.get(w) ?? 0; if (n) bag.set(w, n - 1); else missed++; }
  const rc = Array.from(r);
  return { cerE: dist(rc, Array.from(h)), missedE: missed, chars: rc.length, words: rw.length };
}
const words = s => s.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().toLowerCase().split(' ').filter(Boolean);

/** Where each block starts in the output's words, or -1. */
export function blockPlaces(blocks, text) {
  const hw = words(text);
  return blocks.map(b => {
    const bw = words(b).slice(0, 6);
    let best = -1, score = 0;
    for (let i = 0; i < hw.length; i++) {
      let s = 0; for (let k = 0; k < bw.length; k++) if (hw[i + k] === bw[k]) s++;
      if (s > score) { score = s; best = i; }
    }
    return score >= Math.min(3, bw.length) ? best : -1;
  });
}
/** Blocks found and blocks out of order (found minus the longest increasing run). */
export function orderErrors(places) {
  const f = places.filter(p => p >= 0), tails = [];
  for (const x of f) { let lo = 0, hi = tails.length; while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] < x) lo = m + 1; else hi = m; } tails[lo] = x; }
  return { found: f.length, total: places.length, wrong: f.length - tails.length };
}

const rows = [];
for (const tag of args) for (const r of JSON.parse(fs.readFileSync(path.join(root, `test-results/ocr-eval/layout-${tag}.json`), 'utf8')).rows) {
  const p = byId.get(r.id);
  const blocks = JSON.parse(fs.readFileSync(path.join(DIR, p.blocks), 'utf8'));
  rows.push({ ...r, type: p.type, small: p.small, ...rates(fs.readFileSync(path.join(DIR, p.gt), 'utf8'), r.text), ...orderErrors(blockPlaces(blocks, r.text)) });
}
const configs = [...new Set(rows.map(r => r.config))];
const groups = [...new Set(rows.map(r => `${r.type}${r.small ? ' small' : ''}`))].sort();
const sum = (rs, k) => rs.reduce((a, r) => a + r[k], 0);
const cell = rs => {
  if (!rs.length) return '';
  const cer = sum(rs, 'cerE') / sum(rs, 'chars'), missed = sum(rs, 'missedE') / sum(rs, 'words');
  return `${(cer * 100).toFixed(1)}% / ${(missed * 100).toFixed(1)}% / ${sum(rs, 'wrong')} of ${sum(rs, 'found')} (${sum(rs, 'total') - sum(rs, 'found')} not found) / ${(Math.max(...rs.map(r => r.ms)) / 1000).toFixed(1)} s`;
};
const lines = ['| Pages | ' + configs.map(c => `${c}: CER / words missed / blocks out of order / slowest`).join(' | ') + ' |', '|---|' + configs.map(() => '---').join('|') + '|'];
for (const g of [...groups, 'all']) lines.push(`| ${g} | ${configs.map(c => cell(rows.filter(r => r.config === c && (g === 'all' || `${r.type}${r.small ? ' small' : ''}` === g)))).join(' | ')} |`);
const md = lines.join('\n');
console.log(md);
if (mdOut) fs.writeFileSync(mdOut, md + '\n');
