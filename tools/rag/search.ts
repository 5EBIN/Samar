// Search your files: chunking, BM25 keyword search, meaning search over static embeddings, and the prompt.
// Ported from the demo's RG helpers; the keyword path is unchanged. Pure functions, no engines, no DOM.

import { parseCsv } from '@/lib/csv';

export { parseCsv };
/** conf: mean word confidence (0-100) when the passage was read with OCR; absent for text from the file itself. */
/** page and box (OCR only): which rendered page the passage was read from and where on it, [x, y, w, h] in that
 *  page's pixels, so the answer can be shown beside the part of the page it came from. */
export type Chunk = { src: string; loc: string; text: string; conf?: number; page?: string; box?: [number, number, number, number] };
/** OCR passages whose mean word confidence is below this are marked "low confidence" (Sebin, 12-14). */
export const LOW_CONF = 70;
export const isLow = (c: { conf?: number }) => c.conf !== undefined && c.conf < LOW_CONF;
/** One layout block from OCR, its paragraphs in reading order with each word's confidence. */
export type OcrBlockIn = { paras: { text: string; conf: number[]; box?: [number, number, number, number] }[] };

/**
 * Passages from one page read with OCR. Blocks are kept in Tesseract's reading order and a passage never joins text
 * from two blocks (columns, captions and table cells stay apart); paragraphs inside a block are grouped up to about
 * 120 words. Each passage keeps the mean confidence of its words.
 */
/** Joins Tesseract's blocks that continue one another down the same column (group 10). With automatic page segmentation
 *  (PSM 3) Tesseract makes a block of nearly every paragraph, and a passage per paragraph was too short to hold most answers
 *  (recall@5 fell; see docs/DECISIONS.md, 2026-12-14). A block joins the one before it when it starts below it and they
 *  overlap across by at least half the narrower width, so two columns stay apart. Blocks without a box stay as they are. */
export function joinColumnBlocks(blocks: OcrBlockIn[]): OcrBlockIn[] {
  const boxOf = (b: OcrBlockIn) => {
    const bs = b.paras.map(p => p.box).filter((x): x is [number, number, number, number] => !!x);
    if (!bs.length) return undefined;
    const x0 = Math.min(...bs.map(x => x[0])), y0 = Math.min(...bs.map(x => x[1]));
    return [x0, y0, Math.max(...bs.map(x => x[0] + x[2])), Math.max(...bs.map(x => x[1] + x[3]))] as const;
  };
  const out: OcrBlockIn[] = [];
  let last: readonly [number, number, number, number] | undefined;
  for (const b of blocks) {
    const bx = boxOf(b), prev = out[out.length - 1];
    if (prev && last && bx) {
      const overlap = Math.min(last[2], bx[2]) - Math.max(last[0], bx[0]), narrow = Math.min(last[2] - last[0], bx[2] - bx[0]);
      if (bx[1] >= last[1] && narrow > 0 && overlap >= narrow / 2) {
        prev.paras = [...prev.paras, ...b.paras];
        last = [Math.min(last[0], bx[0]), last[1], Math.max(last[2], bx[2]), Math.max(last[3], bx[3])];
        continue;
      }
    }
    out.push({ ...b, paras: [...b.paras] }); last = bx;
  }
  return out;
}
export function chunkOcrPage(name: string, page: number, blocks: OcrBlockIn[], pageKey?: string): Chunk[] {
  const out: Chunk[] = [];
  blocks.forEach((b, bi) => {
    let buf: OcrBlockIn['paras'] = [], n = 0;
    const flush = () => {
      if (!buf.length) return;
      const conf = buf.flatMap(p => p.conf);
      const bs = buf.map(p => p.box).filter((b): b is [number, number, number, number] => !!b);
      const box: [number, number, number, number] | undefined = bs.length ? (() => { const x0 = Math.min(...bs.map(b => b[0])), y0 = Math.min(...bs.map(b => b[1])); return [x0, y0, Math.max(...bs.map(b => b[0] + b[2])) - x0, Math.max(...bs.map(b => b[1] + b[3])) - y0]; })() : undefined;
      out.push({ src: name, loc: `page ${page} (OCR), block ${bi + 1}`, text: buf.map(p => p.text).join('\n\n'), conf: conf.length ? Math.round(conf.reduce((a, c) => a + c, 0) / conf.length) : 0, ...(pageKey && box ? { page: pageKey, box } : {}) });
      buf = []; n = 0;
    };
    for (const p of b.paras) {
      const w = words(p.text);
      if (n + w > 120 && buf.length) flush();
      buf.push(p); n += w;
    }
    flush();
  });
  return out;
}
export type Hit = Chunk & { score: number; terms: string[]; via: 'keywords' | 'meaning' | 'both' };

export const STOP = new Set('a an and are as at be by can do does for from has have how i if in into is it its me my of on or our so than that the their them then there these they this to was we what when where which who why will with you your'.split(' '));
export const stem = (w: string) => (w.length > 4 ? w.replace(/(ingly|edly|ings|ing|ied|ies|ed|es|s)$/, m => (m === 'ies' || m === 'ied' ? 'y' : '')) : w);
/** Accents are removed after NFKD, so "naïve" is one word (the demo split it into "nai" and "ve"). */
const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
export const tokens = (s: string) => (fold(s).match(/[\p{L}\p{N}]+/gu) ?? []).filter(w => !STOP.has(w)).map(stem);

export const MAX_ROWS = 20000;
const words = (s: string) => s.split(/\s+/).length;

/** Splits text at blank lines into passages of about 120 words; a Markdown heading starts a new passage. */
export function chunkText(name: string, txt: string): Chunk[] {
  const paras = txt.replace(/\r/g, '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean), out: Chunk[] = [];
  let buf: string[] = [], n = 0, start = 1;
  paras.forEach((p, i) => {
    const w = words(p);
    if ((n + w > 120 || /^#{1,6}\s/.test(p)) && buf.length) {
      out.push({ src: name, loc: 'para ' + start + (start < i ? '–' + i : ''), text: buf.join('\n\n') });
      buf = []; n = 0; start = i + 1;
    }
    buf.push(p); n += w;
  });
  if (buf.length) out.push({ src: name, loc: 'para ' + start + (start < paras.length ? '–' + paras.length : ''), text: buf.join('\n\n') });
  return out;
}

/** One passage per row, as "header: value · …". */
export function chunkCsv(name: string, txt: string): Chunk[] {
  const rows = parseCsv(txt);
  if (rows.length < 2) return chunkText(name, txt);
  const h = rows[0]!;
  // The row number is the record's own number, also after blank rows (the demo counted only non-blank rows).
  return rows.map((r, i) => [r, i + 1] as const).slice(1).filter(([r]) => r.some(c => c && c.trim())).slice(0, MAX_ROWS)
    .map(([r, n]) => ({ src: name, loc: 'row ' + n, text: h.map((k, j) => `${k}: ${r[j] ?? ''}`).join(' · ') }));
}

/** One passage per item of the top array (or the first array value, or the object itself). */
export function chunkJson(name: string, txt: string): Chunk[] {
  let j: unknown;
  try { j = JSON.parse(txt); } catch { return chunkText(name, txt); }
  const arr: unknown[] = Array.isArray(j) ? j : (j && typeof j === 'object' ? Object.values(j).find(Array.isArray) as unknown[] | undefined : undefined) ?? [j];
  return arr.slice(0, MAX_ROWS).map((o, i) => ({
    src: name, loc: 'item ' + (i + 1),
    text: o && typeof o === 'object' ? Object.entries(o).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ') : String(o),
  }));
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Visible text of an HTML file, without a DOM parser: scripts, styles and tags removed, common entities decoded. */
export function htmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|template|noscript|svg|head)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/?(p|div|br|li|h[1-6]|tr|section|article|header|footer|blockquote|pre|table|ul|ol)\b[^>]*>/gi, '\n\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' '; }
      return ENT[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*/g, '\n\n')
    .trim();
}

/** Picks the chunker by file extension, as the demo does. */
export function chunkFile(name: string, txt: string): Chunk[] {
  const n = name.toLowerCase();
  return n.endsWith('.csv') ? chunkCsv(name, txt)
    : n.endsWith('.tsv') ? chunkCsv(name, txt.replace(/\t/g, ','))
    : n.endsWith('.json') ? chunkJson(name, txt)
    : chunkText(name, n.endsWith('.html') || n.endsWith('.htm') ? htmlToText(txt) : txt);
}

export type Index = { chunks: Chunk[]; docs: { tf: Map<string, number>; len: number }[]; df: Map<string, number>; N: number; avg: number };

export function buildIndex(chunks: Chunk[]): Index {
  const df = new Map<string, number>();
  const docs = chunks.map(c => {
    const t = tokens(c.text), tf = new Map<string, number>();
    t.forEach(w => tf.set(w, (tf.get(w) ?? 0) + 1));
    tf.forEach((_, w) => df.set(w, (df.get(w) ?? 0) + 1));
    return { tf, len: t.length };
  });
  const N = docs.length, avg = docs.reduce((a, d) => a + d.len, 0) / Math.max(1, N);
  return { chunks, docs, df, N, avg };
}

const K1 = 1.2, B = 0.75;
/** BM25 (k1 1.2, b 0.75) over every passage; returns [index, score] for passages that share a term, best first. */
export function bm25(ix: Index, q: string): [number, number][] {
  const qt = [...new Set(tokens(q))];
  if (!qt.length) return [];
  return ix.docs.map((d, i): [number, number] => {
    let s = 0;
    for (const w of qt) {
      const f = d.tf.get(w);
      if (!f) continue;
      const n = ix.df.get(w)!, idf = Math.log(1 + (ix.N - n + 0.5) / (n + 0.5));
      s += idf * f * (K1 + 1) / (f + K1 * (1 - B + B * d.len / ix.avg));
    }
    return [i, s];
  }).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
}

/** Keyword search, as in the demo. */
export function search(ix: Index, q: string, k = 5): Hit[] {
  const terms = [...new Set(tokens(q))];
  return bm25(ix, q).slice(0, k).map(([i, s]) => ({ ...ix.chunks[i]!, score: s, terms, via: 'keywords' as const }));
}

// ---- Meaning search: binary codes for a fast first pass, then rescoring with the float vectors ----

export type Dense = { vecs: Float32Array[]; bits: Uint8Array[] };
export const toBits = (v: Float32Array) => { const b = new Uint8Array(Math.ceil(v.length / 8)); v.forEach((x, i) => { if (x > 0) b[i >> 3]! |= 1 << (i & 7); }); return b; };
export const hamming = (a: Uint8Array, b: Uint8Array) => { let d = 0; for (let i = 0; i < a.length; i++) { let x = a[i]! ^ b[i]!; while (x) { x &= x - 1; d++; } } return d; };
export const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };
export const denseIndex = (vecs: Float32Array[]): Dense => ({ vecs, bits: vecs.map(toBits) });

/** Passages below this cosine are not a meaning match. On the sample data blink-8M scores the right passage 0.31–0.57
 *  and unrelated passages 0.28 or less (tests/unit/tools/rag.test.ts pins this). */
export const MIN_COS = 0.3;
const isZero = (v: Float32Array) => v.every(x => x === 0);

/** Meaning ranking: Hamming distance picks candidates, cosine rescoring orders them. */
export function denseRank(d: Dense, q: Float32Array, candidates = 100): [number, number][] {
  if (!d.vecs.length || isZero(q)) return [];
  const qb = toBits(q);
  const first = d.bits.map((b, i): [number, number] => [i, hamming(qb, b)]).sort((a, b) => a[1] - b[1]).slice(0, candidates);
  return first.map(([i]): [number, number] => [i, dot(q, d.vecs[i]!)]).filter(([i, c]) => c >= MIN_COS && !isZero(d.vecs[i]!)).sort((a, b) => b[1] - a[1]);
}

export const RRF_K = 50;
/** Reciprocal rank fusion of the keyword and meaning rankings (k = 50). */
export function hybrid(ix: Index, d: Dense, q: string, qv: Float32Array, k = 5): Hit[] {
  const terms = [...new Set(tokens(q))];
  const kw = bm25(ix, q), mn = denseRank(d, qv);
  const score = new Map<number, number>(), via = new Map<number, Hit['via']>();
  kw.forEach(([i], r) => { score.set(i, (score.get(i) ?? 0) + 1 / (RRF_K + r + 1)); via.set(i, 'keywords'); });
  mn.forEach(([i], r) => { score.set(i, (score.get(i) ?? 0) + 1 / (RRF_K + r + 1)); via.set(i, via.has(i) ? 'both' : 'meaning'); });
  return [...score].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, k)
    .map(([i, s]) => ({ ...ix.chunks[i]!, score: s, terms, via: via.get(i)! }));
}

/** Text split into plain and matched runs, for highlighting without HTML. */
export function markParts(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    if (!terms.includes(stem(fold(m[0])))) continue;
    if (m.index > last) out.push({ text: text.slice(last, m.index), hit: false });
    out.push({ text: m[0], hit: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), hit: false });
  return out;
}

/** The grounded prompt, word for word as in the demo. */
export function buildPrompt(q: string, hits: Chunk[]): string {
  return `Answer the question using only the sources below.\n- Cite sources like [1] after each claim.\n- If the sources do not contain the answer, say "Not in the provided sources" and stop.\n- Do not use outside knowledge.\n\nQuestion: ${q}\n\nSources:\n${hits.map((h, i) => `[${i + 1}] ${h.src}, ${h.loc}${isLow(h) ? ` (low confidence: read with OCR at ${h.conf}%, may contain misread words)` : ''}\n${h.text}`).join('\n\n') || '(none found)'}`;
}

export const SAMPLE_QUESTION = 'Can I return a gift card or headphones after a month?';
export const SAMPLE: [string, string][] = [['help-centre.md', `# Returns and refunds

You can return most items within 30 days of delivery for a full refund. Items must be unused and in the original packaging. Refunds go back to the original payment method within 5 to 7 business days after we receive the item.

Opened software, gift cards and personalised items cannot be returned.

# Shipping

Standard shipping in the UAE takes 2 to 4 business days and is free on orders over AED 200. Express shipping arrives the next business day if you order before 2 pm. We ship to India and the GCC; international orders take 5 to 9 business days and may carry import duty.

# Warranty

Electronics carry a 12-month warranty against manufacturing defects. Accidental damage, water damage and normal wear are not covered. To make a claim, send your order number and a photo of the fault to support.

# Account and security

Reset your password from the sign-in page. We never ask for your password by email or phone. Two-step verification can be turned on under Settings, Security.`],
['products.csv', `sku,name,category,price_aed,warranty_months,in_stock
KB-201,Mechanical keyboard,Electronics,349,12,yes
MS-110,Wireless mouse,Electronics,129,12,yes
HD-500,Noise-cancelling headphones,Electronics,899,24,no
BG-030,Laptop backpack,Accessories,189,0,yes
GC-100,Gift card AED 100,Gift cards,100,0,yes
ST-220,Standing desk frame,Furniture,1290,36,yes`]];
