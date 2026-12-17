// OCR eval v3 (Sebin 12-16, router vs pure PaddleOCR, Part 4). The v2 harness (v2.eval.ts, unchanged) plus: the
// reader configuration (OCR_MODE: current, router or pure; older commits only have current), PaddleOCR's models from
// OCR_PP_DIR (eval only; each file checked against its sha256 below), the 20-page scanned PDF read as one PDF through
// the tool (pdf.js's render is replaced by the page scans at pdf.js's scale 2, as Node has no canvas), and per page the
// time and the peak memory of this process (Tesseract's and onnxruntime's workers run in it). Committed before its
// first run, and copied unchanged into older commits to measure them.
//   OCR_V2_DIR=/tmp/ocr-v2 OCR_V2_TAG=<tag> OCR_MODE=router OCR_PP_DIR=/tmp/pp/models npx vitest run -c scripts/ocr-eval/vitest.config.ts v3
// Writes test-results/ocr-eval/v2-<tag>.json (the v2 scorer reads it).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { it } from 'vitest';
import { closeTesseract, configureTesseract } from '@/engines/tesseract';
import * as tool from '@/tools/ocr/tool';
import { patchedNodeWorker } from '../tesseract-patch.mjs';
import { fakeCtx, inFile } from '../../tests/helpers-tools';
import type { Ctx } from '@/tools/types';

const DIR = process.env.OCR_V2_DIR ?? '/tmp/ocr-v2';
const TAG = process.env.OCR_V2_TAG ?? 'run';
const MODE = process.env.OCR_MODE ?? 'current';
const PP = process.env.OCR_PP_DIR ?? '/tmp/pp/models';
const ONLY = process.env.OCR_V2_ONLY?.split(',');
const root = path.resolve(import.meta.dirname, '../..');
const DATA = path.join(root, 'public/models/v1/tesseract/4.0.0_best_int');
type Page = { id: string; langs: string[]; image: string; pdf?: string; pdfPage?: number };
const man = fs.existsSync(path.join(DIR, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8')) as { pages: Page[] } : null;

/** PaddleOCR files (PP-OCRv5 mobile, ONNX; from github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr-models, Apache-2.0). */
const PP_FILES = {
  det: ['detection/PP-OCRv5_mobile_det_infer.onnx', 'd7fe3ea74652890722c0f4d02458b7261d9f5ae6c92904d05707c9eb155c7924'],
  latin: ['recognition/multi/en/v5/en_PP-OCRv5_mobile_rec_infer.onnx', '1081b104a3c44d103511f150763d997a846994431c5775a800c802254c1124bf'],
  deva: ['recognition/multi/devanagari/v5/devanagari_PP-OCRv5_mobile_rec_infer.onnx', '932e2d53fafdfd929131c4e20133f49901288e8ec1ba03b18317a4780b21f3ce'],
  latinDict: ['recognition/multi/en/v5/ppocrv5_en_dict.txt', 'c60d46e9e01d500ed6388fe8681051eac9cf6692e0d57238315be171927a0a1b'],
  devaDict: ['recognition/multi/devanagari/v5/ppocrv5_devanagari_dict.txt', '4bfb5fc511c24da3b1f3a582ae4e07ecd16601997b70b864bb34e111fc646cfe'],
} as const;

type I = Record<string, unknown>;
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
async function pixels(i: I) {
  let img = sharp(Buffer.from(i.image as ArrayBuffer)).flatten({ background: '#ffffff' });
  const m = await img.metadata();
  if (i.maxSide && Math.max(m.width!, m.height!) > Number(i.maxSide)) img = img.resize({ width: m.width! >= m.height! ? Number(i.maxSide) : undefined, height: m.height! > m.width! ? Number(i.maxSide) : undefined });
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { bytes: new Uint8Array(data), width: info.width, height: info.height, type: 'raw/rgba' };
}
async function size(i: I) { const m = await sharp(Buffer.from(i.image as ArrayBuffer)).metadata(); return { width: m.width!, height: m.height! }; }

/** Peak resident memory while fn runs (sampled every 20 ms), in MB. */
async function peak<T>(fn: () => Promise<T>): Promise<{ v: T; mb: number }> {
  let top = process.memoryUsage().rss;
  const t = setInterval(() => { top = Math.max(top, process.memoryUsage().rss); }, 20);
  try { const v = await fn(); top = Math.max(top, process.memoryUsage().rss); return { v, mb: Math.round(top / 1048576) }; } finally { clearInterval(t); }
}

it.skipIf(!man)('OCR v3: the v2 set and the scanned PDF through the tool pipeline', async () => {
  configureTesseract({ workerPath: patchedNodeWorker(root), fetchData: async l => new Uint8Array(fs.readFileSync(path.join(DATA, `${l}.traineddata`))) });
  const words = await import('@/engines/ocrprep/words').catch(() => null);
  words?.configureWords(async () => new Uint8Array(fs.readFileSync(path.join(root, 'public/models/v1/blink-8M/tokenizer.json'))));
  const t = tool as unknown as { setReadMode?: (m: string) => void };
  if (MODE !== 'current') {
    if (!t.setReadMode) throw new Error(`OCR_MODE=${MODE} needs a commit with the router`);
    t.setReadMode(MODE);
    const ort = await import('onnxruntime-web');
    // Older commits (a, b) have neither module: their copy of this harness runs with OCR_MODE=current only.
    const pp = await import('@/engines/ppocr');
    const router = await import('@/tools/ocr/router');
    const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');
    const file = ([p, h]: readonly [string, string]) => ({ url: path.join(PP, p), sha256: h, size: fs.statSync(path.join(PP, p)).size });
    pp.configurePpocr({ ort: async () => ort as never, fetchFile: async (f: { url: string }) => new Uint8Array(fs.readFileSync(f.url)), sha256: async (b: Uint8Array) => sha(b),
      files: { det: file(PP_FILES.det), rec: { latin: file(PP_FILES.latin), deva: file(PP_FILES.deva) }, dict: { latin: file(PP_FILES.latinDict), deva: file(PP_FILES.devaDict) } } });
    router.setPaddle(input => pp.ppocr.run(input, {} as never));
    if (MODE === 'current') router.setPaddle(null);
    router.setCardsToPaddle(process.env.OCR_CARDS_PADDLE !== '0');
  }
  const base = fakeCtx({ 'canvas:encode': encode as never, 'canvas:pixels': pixels as never, 'canvas:size': size as never });
  const prof: Record<string, number> = {};
  let pdfPages: string[] = [];
  const ctx: Ctx = {
    async run(id, input, onProgress) {
      const i = input as { op?: string; psm?: number };
      if (id === 'pdfjs' && i.op === 'render') {
        // pdf.js at scale 2 draws an A4 page at 1191 x 1684 px; each page is its scan drawn at that size.
        const pages = await Promise.all(pdfPages.map(async (f, n) => {
          const b = await sharp(path.join(DIR, f)).resize(1191, 1684, { fit: 'fill' }).png().toBuffer();
          return { n: n + 1, bytes: new Uint8Array(b), width: 1191, height: 1684, ptWidth: 595.28, ptHeight: 841.89 };
        }));
        return { numPages: pages.length, pages } as never;
      }
      const t0 = performance.now();
      try { return await base.run(id, input, onProgress); } finally {
        const k = `${id}:${i.op}${i.psm ? `:${i.psm}` : ''}`;
        prof[k] = (prof[k] ?? 0) + performance.now() - t0;
      }
    },
  };
  const out = path.join(root, `test-results/ocr-eval/v2-${TAG}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const rows: Record<string, unknown>[] = [];
  const save = () => fs.writeFileSync(out, JSON.stringify({ tag: TAG, mode: MODE, date: new Date().toISOString(), rows }, null, 1));
  const want = man!.pages.filter(q => !ONLY || ONLY.includes(q.id) || (q.pdf && ONLY.includes(q.pdf)));
  for (const p of want.filter(q => !q.pdf)) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(DIR, p.image)));
    const t0 = performance.now();
    try {
      const { v: r, mb } = await peak(() => tool.ocr.pipeline(ctx, [inFile(p.image, bytes, 'image/jpeg')], { ...tool.DEFAULTS, langs: p.langs } as never));
      const text = r.files[0] ? new TextDecoder().decode(r.files[0].bytes) : '';
      const extra = r as unknown as { debug?: unknown };
      rows.push({ id: p.id, ms: Math.round(performance.now() - t0), mb, text, raw: text, message: r.message ?? '', kind: r.kind ?? 'ok', stats: r.stats ?? {}, debug: extra.debug });
    } catch (e) {
      rows.push({ id: p.id, ms: Math.round(performance.now() - t0), text: '', raw: '', message: String(e), kind: 'error', stats: {} });
    }
    Object.assign(rows[rows.length - 1]!, { prof: { ...prof } }); for (const k in prof) delete prof[k];
    save(); console.log(p.id, 'done');
  }
  // The scanned PDF, read once as a PDF; its text is split by the tool's page headings into one row per page.
  const pdfs = [...new Set(want.filter(q => q.pdf).map(q => q.pdf!))];
  for (const pdf of pdfs) {
    const ps = man!.pages.filter(q => q.pdf === pdf).sort((a, b) => a.pdfPage! - b.pdfPage!);
    pdfPages = ps.map(q => q.image);
    const marks: number[] = [];
    const t0 = performance.now();
    const { v: r, mb } = await peak(() => tool.ocr.pipeline(ctx, [inFile(pdf, new Uint8Array(fs.readFileSync(path.join(DIR, pdf))), 'application/pdf')], { ...tool.DEFAULTS, langs: ps[0]!.langs, maxPages: 20 } as never,
      (f: number) => { const k = Math.floor(f * ps.length + 1e-9); while (marks.length < k) marks.push(performance.now() - t0); }));
    const total = Math.round(performance.now() - t0);
    const text = r.files[0] ? new TextDecoder().decode(r.files[0].bytes) : '';
    const parts = text.split(/(?:^|\n\n)--- Page (\d+) ---\n\n/);
    const byPage = new Map<number, string>();
    for (let i = 1; i < parts.length; i += 2) byPage.set(Number(parts[i]), (parts[i + 1] ?? '').replace(/\n$/, ''));
    const dbg = (r as unknown as { debug?: { pages?: unknown[] } }).debug?.pages ?? [];
    ps.forEach((q, i) => rows.push({ id: q.id, ms: Math.round((marks[i] ?? total) - (i ? marks[i - 1] ?? 0 : 0)), mb, text: byPage.get(i + 1) ?? '', raw: byPage.get(i + 1) ?? '', message: r.message ?? '', kind: r.kind ?? 'ok', stats: { turned: (dbg[i] as { turn?: number } | undefined)?.turn ? 1 : 0 }, debug: dbg[i], pdf, pdfTotalMs: total }));
    Object.assign(rows[rows.length - 1]!, { prof: { ...prof } }); for (const k in prof) delete prof[k];
    save(); console.log(pdf, 'done', total, 'ms');
  }
  await closeTesseract();
});
