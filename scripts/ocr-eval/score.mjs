// Scores the OCR benchmark (group 9 part 3.2). Reads the raw rows that tests/e2e/ocr-eval.spec.ts wrote
// (test-results/ocr-eval/raw-cpu1.json and, if present, raw-cpu4.json) and the ground truth in $OCR_EVAL_DIR,
// and writes docs/ocr-eval/results.json and docs/ocr-eval/results.md.
//   OCR_EVAL_DIR=/tmp/ocr-eval node scripts/ocr-eval/score.mjs
// CER and WER are edit distance over reference length, after NFC, joining all whitespace into one space and
// trimming. Reading order counts: a multi-column page read across the columns scores worse, as it should.
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.env.OCR_EVAL_DIR ?? '/tmp/ocr-eval';
const root = path.resolve(import.meta.dirname, '../..');
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const byId = new Map(man.pages.map(p => [p.id, p]));

const norm = s => s.normalize('NFC').replace(/\s+/gu, ' ').trim();
function dist(a, b) {
  const n = a.length, m = b.length; if (!n) return m; if (!m) return n;
  let prev = new Uint32Array(m + 1), cur = new Uint32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i; const ai = a[i - 1];
    for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ai === b[j - 1] ? 0 : 1));
    [prev, cur] = [cur, prev];
  }
  return prev[m];
}
const chars = s => Array.from(s);
const rates = (ref, hyp) => {
  const r = norm(ref), h = norm(hyp);
  // Order-free: reference words that appear nowhere in the output (as a multiset). Separates misread words from words
  // read correctly but in another order (multi-column pages, tables), which CER and WER both count as errors.
  const bag = new Map(); for (const w of h ? h.split(' ') : []) bag.set(w, (bag.get(w) ?? 0) + 1);
  let missed = 0; for (const w of r.split(' ')) { const n = bag.get(w) ?? 0; if (n) bag.set(w, n - 1); else missed++; }
  return { cer: dist(chars(r), chars(h)) / Math.max(1, chars(r).length), wer: dist(r.split(' '), h ? h.split(' ') : []) / Math.max(1, r.split(' ').length), missed: missed / Math.max(1, r.split(' ').length), chars: chars(r).length, words: r.split(' ').length };
};
const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; };
const r1 = x => x == null ? null : Math.round(x * 10) / 10, pct = x => Math.round(x * 1000) / 10;

function score({ rows, first, throttle = 'none' }) {
  const dl = new Map(first.map(f => [f.lang, Object.values(f.downloadBytes).reduce((a, b) => a + b, 0)]));
  const scored = rows.map(r => { const p = byId.get(r.id); return { ...r, conf: Number(String(r.conf).replace(/[^\d.]/g, '')) || 0, downloadBytes: r.first ? dl.get(r.lang) : undefined, ...rates(fs.readFileSync(path.join(DIR, p.gt), 'utf8'), r.text) }; });
  // Error rates are weighted by length (total edits over total reference), so a short page doesn't count as much as a long one.
  const group = (f) => {
    const g = {};
    for (const s of scored) { const k = f(s); (g[k] ??= []).push(s); }
    return Object.fromEntries(Object.entries(g).sort().map(([k, a]) => [k, {
      pages: a.length,
      cer: pct(a.reduce((t, s) => t + s.cer * s.chars, 0) / a.reduce((t, s) => t + s.chars, 0)),
      wer: pct(a.reduce((t, s) => t + s.wer * s.words, 0) / a.reduce((t, s) => t + s.words, 0)),
      missed: pct(a.reduce((t, s) => t + s.missed * s.words, 0) / a.reduce((t, s) => t + s.words, 0)),
      medianS: r1(q(a.filter(s => !s.first).map(s => s.ms / 1000), 0.5)),
      p90S: r1(q(a.filter(s => !s.first).map(s => s.ms / 1000), 0.9)),
      meanConf: Math.round(a.reduce((t, s) => t + s.conf, 0) / a.length),
    }]));
  };
  const firsts = scored.filter(s => s.first);
  return {
    throttle,
    pages: scored.length,
    byLanguage: group(s => s.lang),
    byLanguageAndKind: group(s => `${s.lang} ${s.kind}`),
    byPageType: group(s => s.kind === 'photo' ? 'photo (blur, tilt, light)' : { clean: 'clean print', multi: 'multi-column', table: 'tables', small: 'small fonts' }[s.type]),
    speed: { medianS: r1(q(scored.filter(s => !s.first).map(s => s.ms / 1000), 0.5)), p90S: r1(q(scored.filter(s => !s.first).map(s => s.ms / 1000), 0.9)), firstReadS: Object.fromEntries(firsts.map(s => [s.lang, r1(s.ms / 1000)])) },
    memory: { peakMB: Math.max(...scored.map(s => s.peakMB ?? 0)), baseMB: Math.min(...scored.filter(s => s.baseMB).map(s => s.baseMB)) },
    firstRunDownloadMB: Object.fromEntries(firsts.filter(s => s.downloadBytes).map(s => [s.lang, Math.round(s.downloadBytes / 1e5) / 10])),
  };
}

const out = { date: new Date().toISOString().slice(0, 10), engine: 'tesseract.js 7.0.0, Tesseract core 5.1.0-288-g2a9c1, traineddata 4.0.0_best_int', set: `${man.pages.length} pages x 2 (scan, photo); synthetic, see docs/ocr-eval/README.md`, runs: {} };
for (const cpu of [1, 4]) {
  const f = path.join(root, `test-results/ocr-eval/raw-cpu${cpu}.json`);
  if (fs.existsSync(f)) out.runs[`cpu${cpu}x`] = score(JSON.parse(fs.readFileSync(f, 'utf8')));
}
fs.mkdirSync(path.join(root, 'docs/ocr-eval'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs/ocr-eval/results.json'), JSON.stringify(out, null, 1) + '\n');

const table = (title, g, speed = true) => [`### ${title}`, '', `| | pages | CER % | WER % | words missed % (any order) | mean conf |${speed ? ' median s | p90 s |' : ''}`, `|---|---|---|---|---|---|${speed ? '---|---|' : ''}`,
  ...Object.entries(g).map(([k, v]) => `| ${k} | ${v.pages} | ${v.cer} | ${v.wer} | ${v.missed} | ${v.meanConf} |${speed ? ` ${v.medianS ?? '–'} | ${v.p90S ?? '–'} |` : ''}`), ''].join('\n');
let md = `# OCR benchmark\n\n${out.engine}. Read through the site's OCR page in Chromium (Playwright). ${out.set}.\nCER and WER are edit distance over reference length (NFC, whitespace joined), weighted by length. "Words missed" ignores order: reference words found nowhere in the output. Speed excludes each language's first read, which includes the download.\n\n`;
for (const [k, r] of Object.entries(out.runs)) {
  md += `## CPU ${k === 'cpu1x' ? 'unthrottled' : '4x throttled (subset)'}\n\n${k === 'cpu1x' ? '' : `Throttle: ${r.throttle}.\n\n`}`;
  md += table('By language', r.byLanguage) + '\n' + table('By language and capture', r.byLanguageAndKind) + '\n' + table('By page type', r.byPageType) + '\n';
  md += `Speed: median ${r.speed.medianS} s, p90 ${r.speed.p90S} s per page; first read (with download) ${Object.entries(r.speed.firstReadS).map(([l, s]) => `${l} ${s} s`).join(', ')}.\n\n`;
  md += `Memory: peak resident memory of the whole browser ${r.memory.peakMB} MB (idle tab ${r.memory.baseMB} MB). First-run download: ${Object.entries(r.firstRunDownloadMB).map(([l, s]) => `${l} ${s} MB`).join(', ')} (each language measured in a fresh browser profile, so each figure includes the engine).\n\n`;
}
fs.writeFileSync(path.join(root, 'docs/ocr-eval/results.md'), md);
console.log(md);
