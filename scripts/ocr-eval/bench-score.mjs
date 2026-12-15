// Scores the OCR comparison (group 10 part 2.4): reads test-results/ocr-eval/bench-<tag>.json files written by
// bench.eval.ts and prints one table per grouping, configs side by side. Same scoring as score.mjs.
//   OCR_EVAL_DIR=/tmp/ocr-eval node scripts/ocr-eval/bench-score.mjs cpu1 [cpu1-best ...] [--md out.md]
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.env.OCR_EVAL_DIR ?? '/tmp/ocr-eval';
const root = path.resolve(import.meta.dirname, '../..');
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const byId = new Map(man.pages.map(p => [p.id, p]));
const args = process.argv.slice(2);
const mdAt = args.indexOf('--md'); const mdOut = mdAt >= 0 ? args.splice(mdAt, 2)[1] : null;

const norm = s => s.normalize('NFC').replace(/\s+/gu, ' ').trim();
function dist(a, b) {
  const n = a.length, m = b.length; if (!n) return m; if (!m) return n;
  let prev = new Uint32Array(m + 1), cur = new Uint32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) { cur[0] = i; const ai = a[i - 1]; for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ai === b[j - 1] ? 0 : 1)); [prev, cur] = [cur, prev]; }
  return prev[m];
}
export function rates(ref, hyp) {
  const r = norm(ref), h = norm(hyp), rw = r.split(' '), hw = h ? h.split(' ') : [];
  const bag = new Map(); for (const w of hw) bag.set(w, (bag.get(w) ?? 0) + 1);
  let missed = 0; for (const w of rw) { const n = bag.get(w) ?? 0; if (n) bag.set(w, n - 1); else missed++; }
  const rc = Array.from(r);
  return { cerE: dist(rc, Array.from(h)), werE: dist(rw, hw), missedE: missed, chars: rc.length, words: rw.length };
}
const med = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };
const rows = [];
for (const tag of args) for (const r of JSON.parse(fs.readFileSync(path.join(root, `test-results/ocr-eval/bench-${tag}.json`), 'utf8')).rows) {
  const p = byId.get(r.id); rows.push({ ...r, config: args.length > 1 ? `${r.config}@${tag}` : r.config, ...rates(fs.readFileSync(path.join(DIR, p.gt), 'utf8'), r.text) });
}
const configs = [...new Set(rows.map(r => r.config))];
// A config that read only some pages (psm1 reads the multi-column pages) is shown only where it read every page of the row.
const pagesOf = c => new Set(rows.filter(r => r.config === c).map(r => `${r.id} ${r.kind}`));
const TYPE = { clean: 'clean print', multi: 'multi-column', table: 'tables', small: 'small fonts' };
function table(title, key) {
  const keys = [...new Set(rows.map(key))].sort();
  const lines = [`### ${title}`, '', `| | ${configs.map(c => `${c} CER / WER / missed %`).join(' | ')} |`, `|---|${configs.map(() => '---').join('|')}|`];
  for (const k of keys) {
    lines.push(`| ${k} | ${configs.map(c => {
      const a = rows.filter(r => r.config === c && key(r) === k); if (!a.length) return '–';
      const want = new Set(rows.filter(r => key(r) === k).map(r => `${r.id} ${r.kind}`)), have = pagesOf(c);
      if ([...want].some(x => !have.has(x))) return '–';
      const s = f => a.reduce((t, r) => t + r[f], 0);
      return `${(100 * s('cerE') / s('chars')).toFixed(1)} / ${(100 * s('werE') / s('words')).toFixed(1)} / ${(100 * s('missedE') / s('words')).toFixed(1)}`;
    }).join(' | ')} |`);
  }
  return lines.join('\n') + '\n';
}
function flags() {
  const lines = ['### Table warning shown (pages flagged / pages)', '', `| | ${configs.join(' | ')} |`, `|---|${configs.map(() => '---').join('|')}|`];
  for (const [label, f] of [['table pages', r => r.type === 'table'], ['other pages (false alarms)', r => r.type !== 'table']]) lines.push(`| ${label} | ${configs.map(c => { const a = rows.filter(r => r.config === c && f(r)); return a.length ? `${a.filter(r => r.table).length} / ${a.length}` : '–'; }).join(' | ')} |`);
  return lines.join('\n') + '\n';
}
function speed() {
  const lines = ['### Speed (median seconds per page, clean-up included)', '', `| | ${configs.join(' | ')} |`, `|---|${configs.map(() => '---').join('|')}|`];
  for (const k of ['eng', 'ara', 'hin']) lines.push(`| ${k} | ${configs.map(c => { const m = med(rows.filter(r => r.config === c && r.lang === k).map(r => r.ms / 1000)); return m == null ? '–' : m.toFixed(1); }).join(' | ')} |`);
  return lines.join('\n') + '\n';
}
const md = [table('By language', r => r.lang), table('By language and capture', r => `${r.lang} ${r.kind}`), table('By page type and capture', r => `${TYPE[r.type]}, ${r.kind}`), flags(), speed()].join('\n');
console.log(md);
const errs = rows.filter(r => r.error); if (errs.length) console.log('errors:', errs.length, errs[0].error);
if (mdOut) fs.writeFileSync(mdOut, md);
