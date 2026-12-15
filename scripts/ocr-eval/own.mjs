// Runs the OCR comparison on your own pages in eval/ocr-own (Sebin, 12-14, group 10 part 2.7). See its README.
//   npm run ocr:own   (OWN_CONFIGS=baseline,psm3,cleanup[,best] to choose; "best" needs .cache/tessdata_best)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const dir = path.join(root, 'eval/ocr-own');
const pages = [];
for (const lang of ['eng', 'ara', 'hin']) {
  const ld = path.join(dir, lang);
  if (!fs.existsSync(ld)) continue;
  for (const f of fs.readdirSync(ld).filter(f => /\.(jpe?g|png|webp)$/i.test(f)).sort()) {
    const parts = f.replace(/\.[^.]+$/, '').split('.');
    const capture = parts.includes('scan') ? 'scan' : 'photo';
    const type = ['table', 'multi', 'small'].find(t => parts.includes(t)) ?? 'clean';
    const name = parts[0];
    const gt = `${lang}/${name}.txt`;
    if (!fs.existsSync(path.join(dir, gt))) { console.warn(`skipped ${lang}/${f}: no ${gt}`); continue; }
    pages.push({ id: `${lang}-${parts.join('.')}`, lang, type, capture, scan: `${lang}/${f}`, photo: `${lang}/${f}`, gt });
  }
}
if (!pages.length) { console.log('No pages yet: add images and their .txt files to eval/ocr-own/<eng|ara|hin>/ (see its README).'); process.exit(0); }
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ pages }, null, 1));
const env = { ...process.env, OCR_EVAL_DIR: dir, BENCH_TAG: 'own', BENCH_CONFIGS: process.env.OWN_CONFIGS ?? 'baseline,psm3,cleanup', ...(process.env.OWN_CONFIGS?.includes('best') ? { BENCH_CORE: 'simd-lstm' } : {}) };
execFileSync('npx', ['vitest', 'run', '-c', 'scripts/ocr-eval/vitest.config.ts', 'bench'], { cwd: root, env, stdio: 'inherit' });
execFileSync('node', ['scripts/ocr-eval/bench-score.mjs', 'own', '--md', path.join(dir, 'results.md')], { cwd: root, env, stdio: 'inherit' });
