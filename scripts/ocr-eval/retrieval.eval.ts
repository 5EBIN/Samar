// Retrieval over OCR'd pages (group 9 part 3.4). Reads each page of the evaluation set with the real Tesseract engine
// in Node (the same tesseract.js 7.0.0 and 4.0.0_best_int data as the site, block output), builds passages with the
// site's own code (chunkText for ground truth, chunkOcrPage for OCR), and measures recall@5 on 40 questions for BM25,
// blink-8M alone and the hybrid, on ground-truth text vs the OCR text of the scans and of the photos.
//   OCR_EVAL_DIR=/tmp/ocr-eval npx vitest run -c scripts/ocr-eval/vitest.config.ts
// Writes docs/ocr-eval/retrieval.json. OCR reads are cached in $OCR_EVAL_DIR/node-ocr so a rerun is quick.
// Group 10 part 2.5: each capture is read three ways: the site before group 10 (baseline: no page segmentation mode
// passed, so Tesseract's PSM 6), with page segmentation mode 3 and blocks joined down each column (psm3: what the
// question-answering tool does now with scanned PDF pages), and psm3 with our clean-up first (clean-up: what the OCR
// tool does with images; the question-answering tool does not clean PDF pages, as the OCR tool does not by default),
// so the same 40 questions show what each change did.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import sharp from 'sharp';
import { closeTesseract, configureTesseract, tesseract, type Lang, type OcrBlock } from '@/engines/tesseract';
import { ocrprep, type OcrprepOutput } from '@/engines/ocrprep';
import { cleanByDefault } from '@/tools/ocr/tool';
import { buildIndex, chunkOcrPage, chunkText, joinColumnBlocks, denseIndex, denseRank, hybrid, search, type Chunk } from '@/tools/rag/search';
import { patchedNodeWorker } from '../tesseract-patch.mjs';

const DIR = process.env.OCR_EVAL_DIR ?? '/tmp/ocr-eval';
const root = path.resolve(import.meta.dirname, '../..');
const DATA = path.join(root, 'public/models/v1/tesseract/4.0.0_best_int');
type Page = { id: string; lang: Lang; type: string; scan: string; photo: string; gt: string };
type Q = { id: string; lang: Lang; page: string; q: string; a: string; sentence: string };
const man = fs.existsSync(path.join(DIR, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8')) as { pages: Page[]; questions: Q[] } : null;

const W = fs.readFileSync(path.join(root, 'public/models/v1/blink-8M/model.safetensors'));
const model = buildStaticModel(W.buffer.slice(W.byteOffset, W.byteOffset + W.length) as ArrayBuffer, JSON.parse(fs.readFileSync(path.join(root, 'public/models/v1/blink-8M/tokenizer.json'), 'utf8')));

beforeAll(() => configureTesseract({ workerPath: patchedNodeWorker(root), fetchData: async (l: Lang) => new Uint8Array(fs.readFileSync(path.join(DATA, `${l}.traineddata`))) }));
afterAll(closeTesseract);

/** Character trigrams after folding case, marks and spacing, so OCR noise costs a little, not everything. */
const grams = (s: string) => { const t = s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); const g = new Set<string>(); for (let i = 0; i + 3 <= t.length; i++) g.add(t.slice(i, i + 3)); return g; };
/** A passage holds the answer if it is from the right page and contains most of the answer sentence (trigrams). */
/** Stricter: the answer itself survives, as written (after folding case, spacing, Arabic letter forms and digits). */
const fold = (t: string) => t.normalize('NFKC').toLowerCase().replace(/\u0640/g, '').replace(/[\u0622\u0623\u0625]/g, '\u0627').replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[\u0966-\u096f]/g, d => String(d.charCodeAt(0) - 0x966)).replace(/\s+/g, ' ');
const exact = (c: Chunk, q: Q) => c.src === q.page && fold(c.text).includes(fold(q.a));
const holds = (c: Chunk, q: Q) => { if (c.src !== q.page) return false; const s = grams(q.sentence), t = grams(c.text); let n = 0; for (const g of s) if (t.has(g)) n++; return n / s.size >= 0.6; };

type Mode = 'baseline' | 'psm3' | 'site';
const MODES: Mode[] = ['baseline', 'psm3', 'site'];
async function ocrBlocks(file: string, lang: Lang, mode: Mode, kind: 'scan' | 'photo'): Promise<{ blocks: OcrBlock[]; ms: number }> {
  const cache = path.join(DIR, 'node-ocr', `${path.basename(file)}${mode === 'baseline' ? '' : `.${mode}`}.json`);
  if (fs.existsSync(cache)) return JSON.parse(fs.readFileSync(cache, 'utf8'));
  const t0 = performance.now();
  let image: Uint8Array = new Uint8Array(fs.readFileSync(file)), clean = false;
  if (mode === 'site' && cleanByDefault('auto', false, [lang])) {
    // An image (not a PDF page): the OCR tool cleans it up first by default; both captures arrive as images here.
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    image = (await ocrprep.run({ op: 'prepare', rgba: new Uint8Array(data), w: info.width, h: info.height, photo: kind === 'photo' }, {}, new AbortController().signal, () => {}) as OcrprepOutput).pgm;
    clean = true;
  }
  const r = await tesseract.run({ op: 'recognize', image, langs: [lang], detail: true, ...(mode === 'baseline' ? { psm: 6 as const } : { psm: 3 as const, rotate: !clean }) }, {});
  const out = { blocks: r.blocks ?? [], ms: Math.round(performance.now() - t0) };
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, JSON.stringify(out));
  return out;
}

it.skipIf(!man)('recall@5 on ground truth vs OCR text', async () => {
  const versions: Record<string, Chunk[]> = { truth: [] };
  const lowShare: Record<string, [number, number]> = {};
  for (const p of man!.pages) {
    versions.truth!.push(...chunkText(p.id, fs.readFileSync(path.join(DIR, p.gt), 'utf8')));
    for (const kind of ['scan', 'photo'] as const) for (const mode of MODES) {
      const { blocks } = await ocrBlocks(path.join(DIR, p[kind]), p.lang, mode, kind);
      // The site joins Tesseract's blocks down each column before chunking (tools/rag/tool.ts); PSM 6 makes one block per
      // page region already. "unjoined" keeps the PSM 3 blocks as Tesseract gave them, as first measured.
      const ways: [string, typeof blocks][] = mode === 'baseline' ? [[mode, blocks]] : [[mode, joinColumnBlocks(blocks)], [`${mode} unjoined`, blocks]];
      for (const [name, bs] of ways) {
        const cs = chunkOcrPage(p.id, 1, bs).map(c => ({ ...c, src: p.id }));
        const v = `${kind} ${name.replace('site', 'clean-up')}`;
        (versions[v] ??= []).push(...cs);
        const ls = (lowShare[v] ??= [0, 0]); ls[0] += cs.filter(c => (c.conf ?? 100) < 70).length; ls[1] += cs.length;
      }
    }
  }
  const result: Record<string, Record<string, Record<string, number>>> = {};
  for (const [v, chunks] of Object.entries(versions)) {
    const ix = buildIndex(chunks), d = denseIndex(model.embed(chunks.map(c => c.text)));
    const rank = {
      bm25: (q: string) => search(ix, q, 5),
      blink: (q: string) => denseRank(d, model.embed([q])[0]!).slice(0, 5).map(([i]) => chunks[i]!),
      hybrid: (q: string) => hybrid(ix, d, q, model.embed([q])[0]!, 5),
    };
    result[v] = {};
    for (const [m, f] of Object.entries(rank)) {
      const by: Record<string, number[]> = { all: [], eng: [], ara: [], hin: [] }, ex: Record<string, number[]> = { all: [], eng: [], ara: [], hin: [] };
      for (const q of man!.questions) {
        const top = f(q.q), hit = top.some(c => holds(c, q)) ? 1 : 0, hx = top.some(c => exact(c, q)) ? 1 : 0;
        by.all!.push(hit); by[q.lang]!.push(hit); ex.all!.push(hx); ex[q.lang]!.push(hx);
      }
      const rate = (o: Record<string, number[]>) => Object.fromEntries(Object.entries(o).map(([k, a]) => [k, Math.round(1000 * a.reduce((s, x) => s + x, 0) / a.length) / 10]));
      result[v]![m] = rate(by);
      result[v]![`${m} (answer intact)`] = rate(ex);
    }
    result[v]!.passages = { all: chunks.length };
  }
  const out = { date: new Date().toISOString().slice(0, 10), questions: man!.questions.length, k: 5, relevance: 'passage from the answer page holding at least 60% of the answer sentence\'s character trigrams; "answer intact": a passage from the answer page that contains the answer itself (case, spacing, Arabic letter forms and digits folded)', lowConfidencePassages: Object.fromEntries(Object.entries(lowShare).map(([k, [a, b]]) => [k, `${a} of ${b}`])), recall: result };
  fs.mkdirSync(path.join(root, 'docs/ocr-eval'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/ocr-eval/retrieval.json'), JSON.stringify(out, null, 1) + '\n');
  console.log(JSON.stringify(out, null, 1));
  expect(result.truth!.bm25!.all).toBeGreaterThan(0);
}, 3_600_000);
