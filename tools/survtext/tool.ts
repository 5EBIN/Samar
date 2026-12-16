// Feedback and review analyser: sentiment and themes for survey comments or exported reviews (HANDOFF §6, tool 51).
// Sentiment (Sebin, item 3, 2026-12-15): customer-review cue phrases first (cues.ts: a complaint written with friendly
// words reads as negative), then VADER (published rules and lexicon). When the meaning check is on, a small softmax head
// over blink-8M embeddings, trained on 250 hand-labelled reviews (scripts/survtext/head.train.ts, head.json), also
// reads the comment; the comment is Unsure only when the head and VADER pick opposite sides or both are weak.
// Themes: shared words; with the meaning check on, comments are grouped by the meaning of those themes (meaningThemes).
import { z } from 'zod';
import { rowsToCsv } from '@/lib/csv';
import { loadTable, MAX_ROWS, MAX_TABLE_BYTES, TABLE_ACCEPT, type Table } from '@/lib/table';
import { STOP as BASE_STOP } from '../rag/search';
import { checkInput, ToolError, type Ctx, type ToolDef } from '../types';
import { loadHead, predict } from '@/engines/static-embed/head';
import { negCue } from './cues';
import HEAD_JSON from './head.json';
import { pick } from './combine';

export type Label = 'Positive' | 'Negative' | 'Unsure';
export const LABELS: Label[] = ['Positive', 'Negative', 'Unsure'];
export type Comment = {
  i: number; t: string; seg: string;
  c: number; why: [string, number][];   // VADER compound and the words behind it
  cue: string | null;                     // the complaint phrase that made VADER's side Negative, if any
  m: number | null;                       // meaning lean: the head's P(positive) − P(negative); null when off
  h: Label | null;                        // the head's own label; null when off
  auto: Label; label: Label; fixed: boolean;
  terms: string[]; theme: string;
};
export type Theme = { t: string; n: number; p: number; ng: number; u: number };
export type Analysis = { comments: Comment[]; meaning: boolean; tooMany: boolean };

/** VADER's own cut-offs are ±0.05; the demo and this tool use ±0.3 so weak scores read as Unsure. */
export const VADER_CUT = 0.3;
/** The review head and, for the combined mode, the VADER cut-off chosen with it by cross-validation. */
export const HEAD = loadHead(HEAD_JSON.head);
export const HEAD_CUT = HEAD_JSON.cut;
export const MEANING_MAX = 20_000;
const MAX_THEMES = 8, STRONG = 1.9;

export const vaderLabel = (c: number, cut = VADER_CUT): Label => (c >= cut ? 'Positive' : c <= -cut ? 'Negative' : 'Unsure');
/** VADER's side after the cue phrases: a complaint phrase makes it Negative whatever the words score. */
export const ruleLabel = (c: number, cue: string | null, cut = VADER_CUT): Label => (cue ? 'Negative' : vaderLabel(c, cut));
/** The head's label for one comment vector: its top class when at least `sure`, otherwise Unsure. */
export function headLabel(v: Float32Array): { h: Label; m: number } {
  const p = predict(HEAD, v);
  return { h: (p.p >= HEAD.sure ? p.label : 'Unsure') as Label, m: p.probs.Positive! - p.probs.Negative! };
}
/** The hybrid rule: with the meaning check off, cues then VADER; with it on, Unsure only when VADER and the head pick
 * opposite sides or both are weak (Sebin, round 13); when only one picks a side, that side. */
export const combine = (c: number, cue: string | null, h: Label | null): Label => {
  if (h == null) return ruleLabel(c, cue);
  return LABELS[pick(LABELS.indexOf(ruleLabel(c, cue, HEAD_CUT)), LABELS.indexOf(h))]!;
};

const STOP = new Set([...BASE_STOP, ...'was were very not but just really too also get got even still again one two time this that it im ive dont cant will would could all any been has had nobody never every thing things'.split(' ')]);
const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
/** Content words of a comment, as the lexicon spells them (no stemming, so valences can be looked up). */
export const words = (s: string) => [...new Set((fold(s).match(/[\p{L}\p{N}]+/gu) ?? []).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)))];


const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };

/** Word themes (the demo's): the most frequent shared non-sentiment words, each comment under its first match. */
export function wordThemes(terms: string[][]): string[] {
  const top = themeWords(terms);
  return terms.map(ts => top.find(t => ts.includes(t)) ?? 'Other');
}

/** Theme words (the demo's): the most frequent shared non-sentiment words, at most 8. */
export function themeWords(terms: string[][]): string[] {
  const df = new Map<string, number>();
  for (const ts of terms) for (const w of ts) df.set(w, (df.get(w) ?? 0) + 1);
  return [...df].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MAX_THEMES).map(x => x[0]);
}

/**
 * Meaning themes: the theme words seed the groups; each group's centre is the mean embedding of the comments that
 * use its word. Every comment then joins the nearest centre among the themes it mentions, or, if it mentions none,
 * the nearest centre when that is at least JOIN_COS close (so "the agent was rude" joins "support"). The rest is Other.
 * Plain k-means on short comments gave mixed groups on the sample, so the groups are seeded this way.
 */
export const JOIN_COS = 0.5;
export function meaningThemes(V: Float32Array[], terms: string[][]): string[] {
  const top = themeWords(terms);
  if (!top.length) return V.map(() => 'Other');
  const d = V[0]!.length;
  const C = top.map(w => {
    const c = new Float32Array(d);
    terms.forEach((ts, i) => { if (ts.includes(w)) for (let x = 0; x < d; x++) c[x]! += V[i]![x]!; });
    const q = Math.sqrt(dot(c, c)) || 1;
    for (let x = 0; x < d; x++) c[x]! /= q;
    return c;
  });
  return V.map((v, i) => {
    const has = top.map((w, k) => (terms[i]!.includes(w) ? k : -1)).filter(k => k >= 0);
    const pool = has.length ? has : top.map((_, k) => k);
    let bk = -1, bs = -Infinity;
    for (const k of pool) { const s = dot(v, C[k]!); if (s > bs) { bs = s; bk = k; } }
    return has.length || bs >= JOIN_COS ? top[bk]! : 'Other';
  });
}

export const Options = z.object({
  col: z.number().int().min(0),
  seg: z.number().int().min(-1),
  meaning: z.boolean(),
  /** Labels the user fixed, by data row index. */
  fixes: z.record(z.string().regex(/^\d{1,6}$/), z.enum(['Positive', 'Negative', 'Unsure'])).refine(f => Object.keys(f).length <= MAX_ROWS),
}).strict();
export type Options = z.infer<typeof Options>;

/** Embeds texts in batches the engine accepts (at most 2,000 texts and about 1.5 million characters a call). */
async function embedAll(ctx: Ctx, texts: string[], onProgress?: (p: number) => void): Promise<Float32Array[]> {
  const out: Float32Array[] = [];
  let i = 0;
  while (i < texts.length) {
    let j = i, chars = 0;
    while (j < texts.length && j - i < 2000 && (j === i || chars + texts[j]!.length <= 1_500_000)) chars += Math.min(texts[j++]!.length, 1_500_000);
    const r = await ctx.run('static-embed', { op: 'embed', texts: texts.slice(i, j).map(t => t.slice(0, 1_500_000)) });
    out.push(...r.vectors);
    i = j;
    onProgress?.(i / texts.length);
  }
  return out;
}

/** Scores every non-blank comment in one column. Fixes are applied afterwards with applyFixes. */
export async function analyse(ctx: Ctx, t: Table, o: Pick<Options, 'col' | 'seg' | 'meaning'>, onProgress?: (p: number) => void): Promise<Analysis> {
  if (o.col >= t.h.length || o.seg >= t.h.length) throw new ToolError('Pick a column that is in the file.');
  const base = t.rows.flatMap((r, i) => { const s = (r[o.col] ?? '').trim(); return s ? [{ i, t: s, seg: o.seg >= 0 ? r[o.seg] || '(blank)' : '' }] : []; });
  if (!base.length) throw new ToolError('That column has no comments. Pick the column with the written answers.');
  const texts = base.map(b => b.t);
  const { scores } = await ctx.run('vader', { op: 'score', texts });
  const allTerms = base.map(b => words(b.t));
  const uniq = [...new Set(allTerms.flat())];
  const { vals } = await ctx.run('vader', { op: 'valence', words: uniq });
  const strong = new Set(uniq.filter((_, k) => Math.abs(vals![k]!) >= STRONG));
  const terms = allTerms.map(ts => ts.filter(w => !strong.has(w)));
  const tooMany = o.meaning && base.length > MEANING_MAX;
  let heads: ({ h: Label; m: number } | null)[] = base.map(() => null), themes: string[];
  if (o.meaning && !tooMany) {
    const V = await embedAll(ctx, texts, onProgress);
    heads = V.map(headLabel);
    themes = meaningThemes(V, terms);
  } else themes = wordThemes(terms);
  const comments = base.map((b, k) => {
    const s = scores![k]!, hd = heads[k]!, cue = negCue(b.t), auto = combine(s.compound, cue, hd?.h ?? null);
    return { ...b, c: s.compound, why: s.why, cue, m: hd?.m ?? null, h: hd?.h ?? null, auto, label: auto, fixed: false, terms: terms[k]!, theme: themes[k]! };
  });
  return { comments, meaning: o.meaning && !tooMany, tooMany };
}

/** Comments written with no Latin letters (Arabic, Hindi and so on). VADER and the meaning check read English, so these
 * all come out Unsure; the page says so rather than showing a quiet wall of Unsure (real-world pass, 2026-12-13). */
export const notLatin = (cs: Pick<Comment, 't'>[]) => cs.filter(c => /\p{L}/u.test(c.t) && !/\p{Script=Latin}/u.test(c.t)).length;
export const notLatinNote = (n: number, total: number) =>
  `${n === total ? (n === 1 ? 'This comment is' : `All ${n} comments are`) : `${n} of ${total} comments are`} not in English. Sentiment here reads English only, so ${n === 1 ? 'it shows' : 'they show'} as Unsure.`;
export const applyFixes = (cs: Comment[], fixes: Record<string, Label>): Comment[] =>
  cs.map(x => { const f = fixes[String(x.i)]; return f && f !== x.auto ? { ...x, label: f, fixed: true } : { ...x, label: x.auto, fixed: false }; });

/** Themes in order of size, with Other last; each with its label counts. */
export function themeTable(cs: Comment[]): Theme[] {
  const g = new Map<string, Theme>();
  for (const x of cs) {
    const r = g.get(x.theme) ?? { t: x.theme, n: 0, p: 0, ng: 0, u: 0 };
    r.n++; if (x.label === 'Positive') r.p++; else if (x.label === 'Negative') r.ng++; else r.u++;
    g.set(x.theme, r);
  }
  return [...g.values()].sort((a, b) => (a.t === 'Other' ? 1 : 0) - (b.t === 'Other' ? 1 : 0) || b.n - a.n || (a.t < b.t ? -1 : 1));
}

export const counts = (cs: Comment[]) => ({ n: cs.length, p: cs.filter(x => x.label === 'Positive').length, ng: cs.filter(x => x.label === 'Negative').length, u: cs.filter(x => x.label === 'Unsure').length });

/** The export: one row per comment. Row numbers count the header as row 1, as a spreadsheet does. */
export function toCsv(cs: Comment[]): string {
  return '﻿' + rowsToCsv([
    ['row', 'segment', 'theme', 'sentiment', 'changed by hand', 'vader score', 'complaint phrase', 'meaning score', 'comment'],
    ...cs.map(x => [String(x.i + 2), x.seg, x.theme, x.label, x.fixed ? 'yes' : '', x.c.toFixed(4), x.cue ?? '', x.m == null ? '' : x.m.toFixed(4), x.t]),
  ]);
}
/** What "Ask with sources" hands to Search your files. */
export const forRag = (cs: Comment[]) => rowsToCsv([['comment', 'segment', 'theme', 'sentiment'], ...cs.map(x => [x.t, x.seg, x.theme, x.label])]);

export const survtext: ToolDef<Options> = {
  id: 'survtext',
  engines: ['vader', 'static-embed', 'fflate'],
  accepts: TABLE_ACCEPT,
  limits: { maxBytes: MAX_TABLE_BYTES, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(ctx, files, opts, onProgress) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const f = files[0];
    if (!f) throw new ToolError('Add a file of comments.');
    const a = await analyse(ctx, await loadTable(ctx, f), o, onProgress);
    const cs = applyFixes(a.comments, o.fixes), k = counts(cs);
    return {
      files: [{ name: 'comments-analysed.csv', type: 'text/csv', bytes: new TextEncoder().encode(toCsv(cs)) }],
      message: `${k.n} comments: ${k.p} positive, ${k.ng} negative, ${k.u} unsure.`,
      stats: { comments: k.n, positive: k.p, negative: k.ng, unsure: k.u, meaning: a.meaning ? 1 : 0 },
    };
  },
};
