import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { buildStaticModel } from '@/engines/static-embed';
import { tokRange } from '@/lib/tokens';
import {
  bm25, buildIndex, buildPrompt, chunkCsv, chunkFile, chunkJson, chunkText, denseIndex, denseRank, htmlToText, hybrid, markParts,
  chunkOcrPage, joinColumnBlocks, isLow, LOW_CONF, MIN_COS, parseCsv, RRF_K, SAMPLE, SAMPLE_QUESTION, search, stem, tokens,
} from '@/tools/rag/search';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { rag, readSources } from '@/tools/rag/tool';
import type { Ctx } from '@/tools/types';
import '../../helpers-pdfjs';
import '../../helpers-pdfjs';
import { fakeCtx, inFile, samplePdf } from '../../helpers-tools';

const DIR = 'public/models/v1/blink-8M';
const w = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
/** nodeCtx with the static-embed engine built from the self-hosted files (Node cannot fetch /models). */
const embedCtx = (seen: unknown[] = []): Ctx => fakeCtx({ 'static-embed:embed': i => ({ vectors: model.embed(i.texts as string[]), dim: model.dim }) }, seen);
const sampleChunks = () => SAMPLE.flatMap(([n, t]) => chunkFile(n, t));

describe('text and tokens', () => {
  it('stems and drops stop words as the demo does', () => {
    expect(tokens('Can I return the Gift-Cards? Returning, returned!')).toEqual(['return', 'gift', 'card', 'return', 'return']);
    expect(stem('studies')).toBe('study');
    expect(stem('bags')).toBe('bags'); // four letters or fewer are kept
    expect(tokens('Café NAÏVE 42')).toEqual(['cafe', 'naive', '42']); // the demo split "naïve" in two
    expect(markParts('a naïve café', ['naive', 'cafe']).filter(p => p.hit).map(p => p.text)).toEqual(['naïve', 'café']);
  });
  it('chunks text at about 120 words and at headings', () => {
    const c = chunkText('a.md', '# One\n\nfirst para\n\nsecond para\n\n# Two\n\nthird');
    expect(c.map(x => [x.loc, x.text])).toEqual([['para 1–3', '# One\n\nfirst para\n\nsecond para'], ['para 4–5', '# Two\n\nthird']]);
    const long = Array.from({ length: 5 }, (_, i) => `p${i} ` + 'word '.repeat(50)).join('\n\n');
    expect(chunkText('l.txt', long).map(x => x.loc)).toEqual(['para 1–2', 'para 3–4', 'para 5']);
    expect(chunkText('e.txt', '\n\n  \n')).toEqual([]);
  });
  it('reads CSV with quotes and CRLF, one passage per row', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
    expect(chunkCsv('p.csv', 'sku,name\nA1,Mouse\n,\nB2,"Desk, oak"')).toEqual([
      { src: 'p.csv', loc: 'row 2', text: 'sku: A1 · name: Mouse' },
      { src: 'p.csv', loc: 'row 4', text: 'sku: B2 · name: Desk, oak' }, // row 3 is blank; the demo called this row 3
    ]);
    expect(chunkCsv('one.csv', 'just one line')[0]!.loc).toBe('para 1');
    expect(chunkFile('t.tsv', 'a\tb\n1\t2')[0]!.text).toBe('a: 1 · b: 2');
  });
  it('reads JSON arrays, nested arrays and falls back to text', () => {
    expect(chunkJson('j.json', '[{"q":"a","n":{"x":1}},"plain"]').map(c => c.text)).toEqual(['q: a · n: {"x":1}', 'plain']);
    expect(chunkJson('j.json', '{"meta":1,"items":[{"a":1}]}').map(c => c.loc)).toEqual(['item 1']);
    expect(chunkJson('j.json', '{"a":1}')[0]!.text).toBe('a: 1');
    expect(chunkJson('j.json', 'not json')[0]!.loc).toBe('para 1');
  });
  it('turns HTML into text without running or keeping scripts', () => {
    const t = htmlToText('<html><head><title>T</title><style>p{}</style></head><body><h1>Returns</h1><p>Within 30&nbsp;days &amp; free.</p><script>alert(1)</script><!-- x --><p>A&#39;s &#x263A; &bogus;</p></body></html>');
    expect(t).toBe('Returns\n\nWithin 30 days & free.\n\nA\'s ☺ &bogus;');
    expect(chunkFile('page.html', '<p>one</p><p>two</p>').map(c => c.text)).toEqual(['one\n\ntwo']);
  });
  it('estimates tokens: an o200k-style base, then the generic count and range from it (group 11: base by script, not chars ÷ 4)', () => {
    // "We open at seven." is 5 o200k tokens; the range keeps the demo's factors.
    expect(tokRange('We open at seven.')).toEqual({ gen: Math.round(5 * Math.sqrt(1.59)), lo: 5, hi: Math.round(5 * 1.59), code: false });
    // Chinese is about one token per character, not one per four (o200k: 30 for this sentence).
    expect(tokRange('我们每天早上七点开门。咖啡是新鲜烘焙的，面包来自我们自己的烤箱。').lo).toBeGreaterThanOrEqual(25);
    expect(tokRange('f(x){return[a];}').code).toBe(true);
    expect(tokRange('').gen).toBe(0);
  });
});

describe('keyword search (BM25)', () => {
  it('finds the sample answer and keeps the demo ranking (snapshot)', () => {
    const ix = buildIndex(sampleChunks());
    expect(ix.N).toBe(10);
    const hits = search(ix, SAMPLE_QUESTION, 4);
    // Same passages and scores as the demo's RG.search, checked side by side on 2026-12-11.
    expect(hits.map(h => `${h.src} ${h.loc} ${h.score.toFixed(3)}`)).toEqual([
      'help-centre.md para 1–3 6.528', 'products.csv row 6 4.643', 'products.csv row 4 2.619', 'products.csv row 2 0.431',
    ]);
    expect(search(ix, 'warranty electronics', 4).map(h => `${h.loc} ${h.score.toFixed(3)}`)).toEqual(['row 2 1.437', 'row 3 1.437', 'row 4 1.408', 'para 6–7 1.354']);
    expect(hits[0]!.terms).toEqual(['return', 'gift', 'card', 'headphon', 'after', 'month']);
  });
  it('returns nothing for a question with no indexed word, or only stop words', () => {
    const ix = buildIndex(sampleChunks());
    expect(search(ix, 'zebra', 5)).toEqual([]);
    expect(bm25(ix, 'what is the')).toEqual([]);
    expect(search(buildIndex([]), 'returns')).toEqual([]);
  });
  it('highlights matched words in plain-text runs', () => {
    expect(markParts('Returns: gift <b>cards</b>!', ['return', 'card'])).toEqual([
      { text: 'Returns', hit: true }, { text: ': gift <b>', hit: false }, { text: 'cards', hit: true }, { text: '</b>!', hit: false },
    ]);
  });
});

describe('meaning search (blink-8M)', () => {
  const chunks = sampleChunks();
  const d = denseIndex(model.embed(chunks.map(c => c.text)));
  const top = (q: string) => denseRank(d, model.embed([q])[0]!).map(([i, c]) => [chunks[i]!.loc, +c.toFixed(2)] as const);
  it('finds passages by meaning above the threshold, and nothing for unrelated questions', () => {
    expect(top('how do I send it back')[0]![0]).toBe('para 1–3');
    expect(top('delivery time to dubai')[0]![0]).toBe('para 4–5');
    expect(top('forgot login')[0]![0]).toBe('para 8–9');
    expect(top('is my laptop bag covered')[0]![0]).toBe('row 5');
    expect(top('quantum chromodynamics lattice')).toEqual([]);
    expect(top('banana bread recipe')).toEqual([]);
    for (const q of ['how do I send it back', 'money back']) for (const [, c] of top(q)) expect(c).toBeGreaterThanOrEqual(MIN_COS);
  });
  it('merges keyword and meaning rankings with reciprocal rank fusion (k = 50)', () => {
    const ix = buildIndex(chunks);
    const q = 'can I get a reimbursement';
    expect(search(ix, q)).toEqual([]); // no shared word: keyword search alone finds nothing
    const h = hybrid(ix, d, q, model.embed([q])[0]!, 3);
    expect(h[0]).toMatchObject({ loc: 'para 1–3', via: 'meaning' });
    expect(h[0]!.score).toBeCloseTo(1 / (RRF_K + 1));
    const both = hybrid(ix, d, SAMPLE_QUESTION, model.embed([SAMPLE_QUESTION])[0]!, 4);
    expect(both[0]).toMatchObject({ loc: 'para 1–3', via: 'both' });
    expect(both[0]!.score).toBeCloseTo(2 / (RRF_K + 1));
  });
  it('an empty or unknown question embeds to zero and finds nothing by meaning', () => {
    expect(denseRank(d, model.embed([''])[0]!)).toEqual([]);
    expect(denseRank(denseIndex([]), model.embed(['returns'])[0]!)).toEqual([]);
  });
});

describe('prompt', () => {
  it('is word for word the demo prompt, with numbered sources', () => {
    const p = buildPrompt('Q?', [{ src: 'a.md', loc: 'para 1', text: 'A' }, { src: 'b.csv', loc: 'row 2', text: 'B' }]);
    expect(p).toBe('Answer the question using only the sources below.\n- Cite sources like [1] after each claim.\n- If the sources do not contain the answer, say "Not in the provided sources" and stop.\n- Do not use outside knowledge.\n\nQuestion: Q?\n\nSources:\n[1] a.md, para 1\nA\n\n[2] b.csv, row 2\nB');
    expect(buildPrompt('Q?', [])).toMatch(/Sources:\n\(none found\)$/);
  });
});

describe('rag pipeline', () => {
  it('reads PDFs and text files, and returns the prompt as a text file', async () => {
    const pdf = await samplePdf('Returns policy', 2);
    const csv = inFile('products.csv', new TextEncoder().encode(SAMPLE[1]![1]), 'text/csv');
    const r = await rag.pipeline(embedCtx(), [pdf, csv], { question: 'gift card', k: 3, semantic: false });
    expect(r.files[0]!.name).toBe('prompt-with-sources.txt');
    const text = new TextDecoder().decode(r.files[0]!.bytes);
    expect(text).toContain('Question: gift card');
    expect(text).toContain('[1] products.csv, row 6\nsku: GC-100');
    expect(r.stats!.passages).toBeGreaterThan(6);
  });
  it('uses the meaning model only when asked', async () => {
    const md = inFile('help.md', new TextEncoder().encode(SAMPLE[0]![1]), 'text/markdown');
    const off: unknown[] = [], on: unknown[] = [];
    const a = await rag.pipeline(embedCtx(off), [md], { question: 'can I get a reimbursement', k: 2, semantic: false });
    expect(off).toEqual([]);
    expect(a.message).toBe('No passage matches that question.');
    expect(a.kind).toBe('warn');
    const b = await rag.pipeline(embedCtx(on), [md], { question: 'can I get a reimbursement', k: 2, semantic: true });
    expect(on).toHaveLength(2); // passages, then the question
    expect(new TextDecoder().decode(b.files[0]!.bytes)).toContain('[1] help.md, para 1–3');
  });
  it('lists unreadable files and refuses bad options and file types', async () => {
    const bad = inFile('broken.pdf', new TextEncoder().encode('not a pdf'), 'application/pdf');
    const ok = inFile('n.txt', new TextEncoder().encode('gift cards cannot be returned'), 'text/plain');
    const r = await rag.pipeline(embedCtx(), [bad, ok], { question: 'gift card', k: 1, semantic: false });
    expect(r.message).toBe('1 passages found. Could not read broken.pdf.');
    expect(r.kind).toBe('warn');
    await expect(rag.pipeline(embedCtx(), [ok], { question: 'x', k: 11, semantic: false })).rejects.toThrow();
    await expect(rag.pipeline(embedCtx(), [ok], { question: 'x', k: 1, semantic: false, extra: 1 } as never)).rejects.toThrow();
    await expect(rag.pipeline(embedCtx(), [inFile('a.exe', new Uint8Array(1), 'application/x-msdownload')], { question: 'x', k: 1, semantic: false })).rejects.toThrow('not a supported file');
    await expect(rag.pipeline(embedCtx(), [inFile('e.txt', new Uint8Array(0), 'text/plain')], { question: 'x', k: 1, semantic: false })).rejects.toThrow('No text was found');
  });
});

describe('scanned files (OCR pages, group 9)', () => {
  const para = (text: string, conf: number) => ({ text, conf: text.split(' ').map(() => conf) });
  it('keeps blocks apart, in order, with their mean word confidence', () => {
    // Block 1: six words at 90 and three at 80, so the mean is 780 / 9 = 86.7, shown as 87.
    const c = chunkOcrPage('scan.pdf', 4, [
      { paras: [para('Returns are accepted within 30 days.', 90), para('Keep the receipt.', 80)] },
      { paras: [para('Opening hours: 9 to 5.', 50)] },
    ]);
    expect(c).toEqual([
      { src: 'scan.pdf', loc: 'page 4 (OCR), block 1', text: 'Returns are accepted within 30 days.\n\nKeep the receipt.', conf: 87 },
      { src: 'scan.pdf', loc: 'page 4 (OCR), block 2', text: 'Opening hours: 9 to 5.', conf: 50 },
    ]);
    expect(c.map(isLow)).toEqual([false, true]);
    expect(isLow({ conf: LOW_CONF })).toBe(false);
    expect(isLow({})).toBe(false); // text from the file itself is never marked
  });
  it('splits a long block but never joins two blocks', () => {
    const long = Array.from({ length: 90 }, (_, i) => `w${i}`).join(' ');
    const c = chunkOcrPage('a.pdf', 1, [{ paras: [para(long, 90), para(long, 90)] }, { paras: [para('tail', 90)] }]);
    expect(c.map(x => x.loc)).toEqual(['page 1 (OCR), block 1', 'page 1 (OCR), block 1', 'page 1 (OCR), block 2']);
  });
  it('marks low-confidence passages in the prompt with sources', () => {
    const p = buildPrompt('Q?', [{ src: 's.pdf', loc: 'page 2 (OCR), block 1', text: 'A', conf: 55 }, { src: 's.pdf', loc: 'page 3 (OCR), block 1', text: 'B', conf: 91 }]);
    expect(p).toContain('[1] s.pdf, page 2 (OCR), block 1 (low confidence: read with OCR at 55%, may contain misread words)\nA');
    expect(p).toContain('[2] s.pdf, page 3 (OCR), block 1\nB');
  });
  it('reads a PDF page without a text layer with OCR and says so; text pages keep their own text', async () => {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([400, 400]).drawText('Gift cards cannot be returned.', { x: 40, y: 300, size: 14, font });
    doc.addPage([400, 400]); // a scan: no text layer
    const pdf = inFile('mixed.pdf', await doc.save(), 'application/pdf');
    const seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({
      'pdfjs:render': i => ({ numPages: 2, pages: (i.pages as number[]).map(n => ({ n, bytes: new Uint8Array([1]), width: 1, height: 1, ptWidth: 1, ptHeight: 1 })) }),
      'tesseract:recognize': () => ({ text: 'x', confidence: 60, blocks: [{ paras: [para('Headphones can be returned within 14 days.', 60)] }] }),
    }, seen as unknown[]);
    const r = await rag.pipeline(ctx, [pdf], { question: 'return headphones', k: 2, semantic: false, ocrLangs: ['ara'] });
    expect(seen.filter(x => x.op === 'render').map(x => x.pages)).toEqual([[2]]);
    expect(seen.find(x => x.op === 'recognize')).toMatchObject({ langs: ['ara'], detail: true });
    expect(r.message).toBe('2 passages found. mixed.pdf: Page 2 read with OCR.');
    const t = new TextDecoder().decode(r.files[0]!.bytes);
    expect(t).toContain('[1] mixed.pdf, page 2 (OCR), block 1 (low confidence: read with OCR at 60%, may contain misread words)\nHeadphones can be returned within 14 days.');
    expect(t).toContain('mixed.pdf, page 1, para 1\nGift cards cannot be returned.');
    expect(r.stats).toMatchObject({ passages: 2, hits: 2, lowConfidence: 1 });
  });
  it('reads scanned pages with automatic layout (PSM 3) and keeps the page image for passages with a box (group 10)', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([400, 400]); doc.addPage([400, 400]);
    const pdf = inFile('scan.pdf', await doc.save(), 'application/pdf');
    const seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({
      'pdfjs:render': i => ({ numPages: 2, pages: (i.pages as number[]).map(n => ({ n, bytes: new Uint8Array([n]), width: 1, height: 1, ptWidth: 1, ptHeight: 1 })) }),
      // Page 1 has a box, page 2 none (an older engine): only page 1 keeps its image.
      'tesseract:recognize': i => ({ text: 'x', confidence: 90, blocks: [{ paras: [{ ...para('Total due 412.50', 90), ...((i.image as Uint8Array)[0] === 1 ? { box: [10, 20, 30, 40] } : {}) }] }] }),
    }, seen as unknown[]);
    const s = await readSources(ctx, [pdf]);
    expect(seen.filter(x => x.op === 'recognize').every(x => x.psm === 3)).toBe(true);
    expect(s.chunks.map(c => [c.page, c.box])).toEqual([['0:1', [10, 20, 30, 40]], [undefined, undefined]]);
    expect([...s.pages.keys()]).toEqual(['0:1']);
    expect([...s.pages.get('0:1')!]).toEqual([1]);
  });
  it('a block\'s box covers all its paragraphs', () => {
    const c = chunkOcrPage('a.pdf', 1, [{ paras: [{ ...para('one', 90), box: [10, 10, 20, 5] }, { ...para('two', 90), box: [5, 30, 10, 10] }] }], 'k');
    expect(c[0]).toMatchObject({ page: 'k', box: [5, 10, 25, 30] });
  });
});

describe('joinColumnBlocks (group 10)', () => {
  const p = (text: string, box: [number, number, number, number]) => ({ text, conf: [90], box });
  it('joins blocks down one column and keeps two columns apart', () => {
    const left1 = { paras: [p('L1', [10, 10, 200, 40])] }, left2 = { paras: [p('L2', [12, 70, 190, 40])] };
    const right1 = { paras: [p('R1', [300, 10, 200, 40])] }, right2 = { paras: [p('R2', [300, 70, 200, 40])] };
    const out = joinColumnBlocks([left1, left2, right1, right2]);
    expect(out.map(b => b.paras.map(x => x.text))).toEqual([['L1', 'L2'], ['R1', 'R2']]);
  });
  it('does not join a block that starts above the one before, or one without a box', () => {
    const a = { paras: [p('A', [10, 100, 200, 40])] }, up = { paras: [p('B', [10, 20, 200, 40])] }, nobox = { paras: [{ text: 'C', conf: [90] }] };
    expect(joinColumnBlocks([a, up, nobox]).map(b => b.paras.map(x => x.text))).toEqual([['A'], ['B'], ['C']]);
  });
  it('leaves its input unchanged', () => {
    const a = { paras: [p('A', [10, 10, 200, 40])] }, b = { paras: [p('B', [10, 60, 200, 40])] };
    joinColumnBlocks([a, b]);
    expect(a.paras.map(x => x.text)).toEqual(['A']);
  });
});
