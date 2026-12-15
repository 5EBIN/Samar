// OCR comparison (Sebin, 12-14, group 10 part 2.4): the same 100 images (50 pages, scan and photo) read four ways in
// Node with tesseract.js 7.0.0, one after another so every configuration sees the same pages:
//   baseline  - the site before group 10: the image as is, no page segmentation mode passed (Tesseract's default)
//   psm3      - page segmentation mode 3 (fully automatic), lines through tools/ocr/layout as the site does; also
//               psm1 (Tesseract's text only) on the multi-column pages
//   cleanup   - psm3 and our clean-up (engines/ocrprep) with tables kept as rows (tools/ocr/layout)
//   best      - cleanup with the tessdata_best (float) models instead of best_int, for comparison only
// Writes test-results/ocr-eval/bench-<tag>.json with each read's text and time; score with bench-score.mjs.
//   OCR_EVAL_DIR=/tmp/ocr-eval BENCH_TAG=cpu1 [BENCH_ONLY=ids] [BENCH_CONFIGS=a,b] npx vitest run -c scripts/ocr-eval/vitest.config.ts bench
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import { it } from 'vitest';
import { prepare, toPgm, type Gray, type PrepOptions } from '@/engines/ocrprep/prep';
import { pageText, toLines, wordHeight } from '@/tools/ocr/layout';
import { patchedNodeWorker } from '../tesseract-patch.mjs';

const DIR = process.env.OCR_EVAL_DIR ?? '/tmp/ocr-eval';
const root = path.resolve(import.meta.dirname, '../..');
const INT = path.join(root, 'public/models/v1/tesseract/4.0.0_best_int');
const BEST = path.join(root, '.cache/tessdata_best/e12c65a');
type Page = { id: string; lang: 'eng' | 'ara' | 'hin'; type: string; scan: string; photo: string; gt: string; capture?: 'scan' | 'photo' };
const man = fs.existsSync(path.join(DIR, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8')) as { pages: Page[] } : null;
const only = process.env.BENCH_ONLY?.split(',');
const PREPS: Record<string, PrepOptions> = JSON.parse(process.env.BENCH_PREPS ?? '{}');
const configs = process.env.BENCH_CONFIGS?.split(',') ?? ['baseline', 'psm3', 'psm1', 'cleanup', 'best'];
const tag = process.env.BENCH_TAG ?? 'cpu1';
// tesseract.js picks the relaxed-SIMD core when the engine has it (Node 22 and current Chrome do). That build has no float
// dot product, so the float "best" models abort in it; BENCH_CORE=simd-lstm|lstm pins another core for a run.
function workerFor(core: string | undefined): string {
  const base = patchedNodeWorker(root);
  if (!core) return base;
  const src = path.resolve(base, '../../../..');
  const out = path.join(root, '.cache/tesseract-js-bench', core);
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(src, out, { recursive: true });
  const req = `require('${path.join(root, 'node_modules/tesseract.js-core', `tesseract-core-${core}`)}')`;
  fs.writeFileSync(path.join(out, 'src/worker-script/node/getCore.js'), `'use strict';\nlet C = null;\nmodule.exports = async (_o, _, res) => { if (C === null) { res.progress({ status: 'loading tesseract core', progress: 0 }); C = ${req}; res.progress({ status: 'loading tesseract core', progress: 1 }); } return C; };\n`);
  return path.join(out, 'src/worker-script/node/index.js');
}
const workerPath = workerFor(process.env.BENCH_CORE);

type Row = { id: string; lang: string; type: string; kind: 'scan' | 'photo'; config: string; text: string; conf: number; ms: number; prepMs: number; table: boolean; error?: string };

it.skipIf(!man)('OCR comparison', async () => {
  const pages = man!.pages.filter(p => !only || only.includes(p.id));
  const rows: Row[] = [];
  const out = path.join(root, `test-results/ocr-eval/bench-${tag}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  for (const lang of ['eng', 'ara', 'hin'] as const) {
    const lp = pages.filter(p => p.lang === lang);
    if (!lp.length) continue;
    for (const config of configs) {
      const dataDir = config === 'best' ? BEST : INT;
      const worker = await createWorker([{ code: lang, data: new Uint8Array(fs.readFileSync(path.join(dataDir, `${lang}.traineddata`))) }] as never, 1, {
        workerPath, cacheMethod: 'none', gzip: false,
      } as never);
      if (config !== 'baseline') await worker.setParameters({ tessedit_pageseg_mode: (config === 'psm1' ? '1' : '3') as never });
      for (const p of lp) {
        if (config === 'psm1' && p.type !== 'multi') continue;
        for (const kind of (process.env.BENCH_KIND ? [process.env.BENCH_KIND] : p.capture ? [p.capture] : ['scan', 'photo']) as ('scan' | 'photo')[]) {
          const file = path.join(DIR, p[kind]);
          let image: Uint8Array = new Uint8Array(fs.readFileSync(file)), letter = 30, table = null as ReturnType<typeof prepare>['info']['table'];
          let prepMs = 0;
          if (config === 'cleanup' || config === 'best' || config in PREPS) {
            const t0 = performance.now();
            const { data, info } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true });
            const g: Gray = { w: info.width, h: info.height, d: new Uint8Array(data) };
            // As the site's engine runs it (engines/ocrprep): grey output with even lighting, photos also smoothed.
            const r = prepare(g, { denoise: kind === 'photo', binarise: false, ...PREPS[config] });
            image = toPgm(r.image); letter = r.info.letter; table = r.info.table;
            prepMs = Math.round(performance.now() - t0);
          }
          const t1 = performance.now();
          try {
            const r = await worker.recognize(image as never, { rotateAuto: config === 'baseline' || config === 'layout' || config.startsWith('psm') }, { text: true, blocks: true });
            const ms = Math.round(performance.now() - t1) + prepMs;
            // psm3 and later read as the site does: Tesseract's lines through tools/ocr/layout (columns, tables as rows).
            const text = config === 'baseline' || config === 'psm1' ? { text: r.data.text ?? '', table: false } : pageText(toLines(r.data.blocks), table, prepMs ? letter : wordHeight(toLines(r.data.blocks)));
            rows.push({ id: p.id, lang, type: p.type, kind, config, text: text.text, conf: Math.round(r.data.confidence ?? 0), ms, prepMs, table: text.table });
          } catch (e) {
            rows.push({ id: p.id, lang, type: p.type, kind, config, text: '', conf: 0, ms: Math.round(performance.now() - t1), prepMs, table: false, error: String(e) });
          }
        }
      }
      await worker.terminate();
      fs.writeFileSync(out, JSON.stringify({ tag, date: new Date().toISOString(), rows }, null, 1));
      console.log(lang, config, 'done', rows.length);
    }
  }
});
