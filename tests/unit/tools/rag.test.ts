import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { buildStaticModel } from '@/engines/static-embed';
import { tokRange } from '@/lib/tokens';
import {
  bm25, buildIndex, buildPrompt, chunkCsv, chunkFile, chunkJson, chunkText, denseIndex, denseRank, htmlToText, hybrid, markParts,
  MIN_COS, parseCsv, RRF_K, SAMPLE, SAMPLE_QUESTION, search, stem, tokens,
} from '@/tools/rag/search';
import { rag } from '@/tools/rag/tool';
import type { Ctx } from '@/tools/types';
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
  it('estimates tokens like the demo', () => {
    expect(tokRange('a'.repeat(400))).toEqual({ gen: Math.round(100 * Math.sqrt(1.59)), lo: 100, hi: 159, code: false });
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
