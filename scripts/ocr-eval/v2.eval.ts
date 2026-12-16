// OCR regression eval v2 (Sebin, 2026-12-16, step 1): runs the OCR tool's own pipeline in Node on the v2 set
// (v2-render.mjs), with the real Tesseract engine and image clean-up; only the canvas operations (resize, turn, pixels)
// are done with sharp, as Node has no canvas. The same file is copied unchanged into older commits to measure them.
// Committed before any fix and not changed after its first run.
//   OCR_V2_DIR=/tmp/ocr-v2 OCR_V2_TAG=<tag> npx vitest run -c scripts/ocr-eval/vitest.config.ts v2
// Writes test-results/ocr-eval/v2-<tag>.json; score with v2-score.mjs.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { it } from 'vitest';
import { closeTesseract, configureTesseract } from '@/engines/tesseract';
import { DEFAULTS, ocr } from '@/tools/ocr/tool';
import { patchedNodeWorker } from '../tesseract-patch.mjs';
import { fakeCtx, inFile } from '../../tests/helpers-tools';
import type { Ctx } from '@/tools/types';

const DIR = process.env.OCR_V2_DIR ?? '/tmp/ocr-v2';
const TAG = process.env.OCR_V2_TAG ?? 'run';
const ONLY = process.env.OCR_V2_ONLY?.split(',');
const root = path.resolve(import.meta.dirname, '../..');
const DATA = path.join(root, 'public/models/v1/tesseract/4.0.0_best_int');
const man = fs.existsSync(path.join(DIR, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8')) as { pages: { id: string; langs: string[]; image: string }[] } : null;

type I = Record<string, unknown>;
/** The canvas engine's encode: crop, scale (width/height or maxSide, never above), quarter turns clockwise, white background. */
async function encode(i: I) {
  let img = sharp(Buffer.from(i.image as ArrayBuffer)).flatten({ background: (i.background as string) ?? '#ffffff' });
  const m = await img.metadata();
  let W = m.width!, H = m.height!;
  const crop = i.crop as number[] | undefined;
  if (crop) { img = sharp(await img.extract({ left: Math.round(crop[0]!), top: Math.round(crop[1]!), width: Math.round(crop[2]!), height: Math.round(crop[3]!) }).png().toBuffer()); W = Math.round(crop[2]!); H = Math.round(crop[3]!); }
  let w = W, h = H;
  if (i.width && i.height) { w = Number(i.width); h = Number(i.height); }
  else if (i.maxSide) { const k = Math.min(1, Number(i.maxSide) / Math.max(W, H)); w = Math.max(1, Math.round(W * k)); h = Math.max(1, Math.round(H * k)); }
  if (w !== W || h !== H) img = sharp(await img.resize(w, h, { fit: 'fill' }).png().toBuffer());
  const turn = Number(i.turn ?? 0);
  if (turn) img = sharp(await img.rotate(90 * turn).png().toBuffer());
  const out = await img.png().toBuffer({ resolveWithObject: true });
  return { bytes: new Uint8Array(out.data), width: out.info.width, height: out.info.height, type: 'image/png' };
}
/** The canvas engine's pixels: RGBA, scaled down to maxSide if given, never enlarged. */
async function pixels(i: I) {
  let img = sharp(Buffer.from(i.image as ArrayBuffer)).flatten({ background: '#ffffff' });
  const m = await img.metadata();
  if (i.maxSide && Math.max(m.width!, m.height!) > Number(i.maxSide)) img = img.resize({ width: m.width! >= m.height! ? Number(i.maxSide) : undefined, height: m.height! > m.width! ? Number(i.maxSide) : undefined });
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { bytes: new Uint8Array(data), width: info.width, height: info.height, type: 'raw/rgba' };
}
async function size(i: I) { const m = await sharp(Buffer.from(i.image as ArrayBuffer)).metadata(); return { width: m.width!, height: m.height! }; }

it.skipIf(!man)('OCR v2 set through the tool pipeline', async () => {
  configureTesseract({ workerPath: patchedNodeWorker(root), fetchData: async l => new Uint8Array(fs.readFileSync(path.join(DATA, `${l}.traineddata`))) });
  // The OCR word check's list (tokenizer.json of blink-8M), where this commit has one (the column fix, 12-16).
  const words = await import('@/engines/ocrprep/words').catch(() => null);
  words?.configureWords(async () => new Uint8Array(fs.readFileSync(path.join(root, 'public/models/v1/blink-8M/tokenizer.json'))));
  const base = fakeCtx({ 'canvas:encode': encode as never, 'canvas:pixels': pixels as never, 'canvas:size': size as never });
  // Time per engine step for each page (Sebin 12-16, OCR speed), kept in its row as `prof` (ms by engine:op[:psm]).
  const prof: Record<string, number> = {};
  const ctx: Ctx = {
    async run(id, input, onProgress) {
      const t = performance.now();
      try { return await base.run(id, input, onProgress); } finally {
        const i = input as { op?: string; psm?: number }, k = `${id}:${i.op}${i.psm ? `:${i.psm}` : ''}`;
        prof[k] = (prof[k] ?? 0) + performance.now() - t;
      }
    },
  };
  const out = path.join(root, `test-results/ocr-eval/v2-${TAG}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const rows: unknown[] = [];
  for (const p of man!.pages.filter(q => !ONLY || ONLY.includes(q.id))) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(DIR, p.image)));
    const t0 = performance.now();
    try {
      const r = await ocr.pipeline(ctx, [inFile(p.image, bytes, 'image/jpeg')], { ...DEFAULTS, langs: p.langs } as never);
      const text = r.files[0] ? new TextDecoder().decode(r.files[0].bytes) : '';
      const extra = r as unknown as { raw?: string; debug?: unknown };
      rows.push({ id: p.id, ms: Math.round(performance.now() - t0), text, raw: extra.raw ?? text, message: r.message ?? '', kind: r.kind ?? 'ok', stats: r.stats ?? {}, debug: extra.debug });
    } catch (e) {
      rows.push({ id: p.id, ms: Math.round(performance.now() - t0), text: '', raw: '', message: String(e), kind: 'error', stats: {} });
    }
    Object.assign(rows[rows.length - 1] as object, { prof: { ...prof } }); for (const k in prof) delete prof[k];
    fs.writeFileSync(out, JSON.stringify({ tag: TAG, date: new Date().toISOString(), rows }, null, 1));
    console.log(p.id, 'done');
  }
  await closeTesseract();
});
