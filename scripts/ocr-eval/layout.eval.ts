// Reading-order benchmark on the synthetic layout set (round 13 part C; set from layout-render.mjs). Every variant reads
// the same images in Node with tesseract.js 7.0.0 and the site's own clean-up, as the site does for an image:
//   current - page segmentation mode 3, lines through tools/ocr/layout in Tesseract's block order (the site today)
//   xycut   - the same read, Tesseract's blocks re-ordered by recursive XY-cut over their boxes (part C1)
//   segment - our own segmentation (engines/ocrprep/segment), each block read on its own in mode 6 (part C2)
// Mixed pages are read with Hindi and English, as a user would choose; English pages with English.
// Writes test-results/ocr-eval/layout-<tag>.json; score with layout-score.mjs.
//   OCR_LAYOUT_DIR=/tmp/ocr-layout LAYOUT_CONFIGS=current,xycut npx vitest run -c scripts/ocr-eval/vitest.config.ts layout
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import { it } from 'vitest';
import { prepare, toPgm, type Gray } from '@/engines/ocrprep/prep';
import { pageText, toLines, type BlockOrder } from '@/tools/ocr/layout';
import { patchedNodeWorker } from '../tesseract-patch.mjs';

const DIR = process.env.OCR_LAYOUT_DIR ?? '/tmp/ocr-layout';
const root = path.resolve(import.meta.dirname, '../..');
const INT = path.join(root, 'public/models/v1/tesseract/4.0.0_best_int');
type Page = { id: string; page: string; type: string; lang: 'eng' | 'mixed'; small: boolean; image: string };
const man = fs.existsSync(path.join(DIR, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8')) as { pages: Page[] } : null;
const configs = process.env.LAYOUT_CONFIGS?.split(',') ?? ['current', 'xycut'];
const only = process.env.LAYOUT_ONLY?.split(',');
const tag = process.env.LAYOUT_TAG ?? 'run';
type Langs = ('eng' | 'hin')[];
export type Reader = (image: Uint8Array, langs: Langs, psm: 3 | 6, rect?: { left: number; top: number; width: number; height: number }) => Promise<{ text: string; blocks: unknown; conf: number }>;

it.skipIf(!man)('OCR reading order on the layout set', async () => {
  const workers = new Map<string, Awaited<ReturnType<typeof createWorker>>>();
  const psmOf = new Map<string, string>();
  const read: Reader = async (image, langs, psm, rect) => {
    const key = langs.join('+');
    let w = workers.get(key);
    if (!w) {
      w = await createWorker(langs.map(code => ({ code, data: new Uint8Array(fs.readFileSync(path.join(INT, `${code}.traineddata`))) })) as never, 1, { workerPath: patchedNodeWorker(root), cacheMethod: 'none', gzip: false } as never);
      workers.set(key, w);
    }
    if (psmOf.get(key) !== String(psm)) { await w.setParameters({ tessedit_pageseg_mode: String(psm) as never }); psmOf.set(key, String(psm)); }
    const r = await w.recognize(image as never, { rotateAuto: false, ...(rect ? { rectangle: rect } : {}) }, { text: true, blocks: true });
    return { text: r.data.text ?? '', blocks: r.data.blocks, conf: Math.round(r.data.confidence ?? 0) };
  };
  const rows: { id: string; config: string; text: string; ms: number; blocks?: number; letter: number; error?: string }[] = [];
  const out = path.join(root, `test-results/ocr-eval/layout-${tag}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  for (const p of man!.pages.filter(q => !only || only.includes(q.id))) {
    const langs: Langs = p.lang === 'eng' ? ['eng'] : ['hin', 'eng'];
    const { data, info } = await sharp(path.join(DIR, p.image)).greyscale().raw().toBuffer({ resolveWithObject: true });
    const g: Gray = { w: info.width, h: info.height, d: new Uint8Array(data) };
    for (const config of configs) {
      const t0 = performance.now();
      try {
        // As the site's engine runs it for an image (engines/ocrprep): grey output, even lighting, smoothed.
        const pr = prepare(g, { denoise: true, binarise: false });
        const image = toPgm(pr.image);
        if (config === 'segment') {
          const { readBlocks } = await import('@/tools/ocr/segmented');
          const { blockRects } = await import('@/engines/ocrprep/segment');
          const rects = blockRects(pr.image, pr.info);
          const r0 = await readBlocks(rects, langs, (l, rect) => read(image, l as Langs, 6, rect).then(x => ({ text: x.text, conf: x.conf })), pr.info.table);
          const r = { ...r0, blocks: rects.length };
          rows.push({ id: p.id, config, text: r.text, ms: Math.round(performance.now() - t0), blocks: r.blocks, letter: pr.info.letter });
        } else {
          const r = await read(image, langs, 3);
          const lines = toLines(r.blocks);
          const t = pageText(lines, pr.info.table, pr.info.letter, (config === 'xycut' ? 'xycut' : 'tesseract') as BlockOrder);
          rows.push({ id: p.id, config, text: t.text || r.text, ms: Math.round(performance.now() - t0), letter: pr.info.letter });
        }
      } catch (e) {
        rows.push({ id: p.id, config, text: '', ms: Math.round(performance.now() - t0), letter: 0, error: String(e) });
      }
      fs.writeFileSync(out, JSON.stringify({ tag, date: new Date().toISOString(), rows }, null, 1));
    }
    console.log(p.id, 'done');
  }
  for (const w of workers.values()) await w.terminate();
});
