import { z } from 'zod';
import { parseCsv } from '@/lib/csv';
import { checkInput, ToolError, type ToolDef } from '../types';
import {
  build, content, exportDoc, FAM, famFor, fileBase, fromCsv, hex2lch, mood, page, SAMPLE,
  type Candidate, type Content, type CsvContent, type FamilyId, type Page,
} from './gen';

export const MAX_SEED = 2147483646;
export const Options = z.object({
  name: z.string().max(300),
  tag: z.string().max(300),
  sub: z.string().max(1000),
  features: z.string().max(4000),
  goal: z.enum(['sell', 'lead']),
  style: z.enum(['auto', 'clean', 'editorial', 'bold']),
  colour: z.string().regex(/^#[0-9a-f]{6}$/i).nullable(),
  dark: z.boolean(),
  seed: z.number().int().min(1).max(MAX_SEED),
  pick: z.number().int().min(0).max(5),
}).strict();
export type Options = z.infer<typeof Options>;

export const DEFAULTS: Options = {
  name: SAMPLE.name, tag: SAMPLE.tag, sub: SAMPLE.sub, features: SAMPLE.feats.map(f => f.join(': ')).join('\n'),
  goal: 'sell', style: 'auto', colour: null, dark: false, seed: 7, pick: 0,
};
/** The next set of pages: the demo's "More options" step. */
export const nextSeed = (s: number) => s * 48271 % 2147483647;
/** Hue offsets per option when the colour comes from the brief, so the six pages differ in colour too. */
export const SHIFTS = [0, 0, 12, -12, 24, -24];

export type Result = { cand: Candidate; page: Page };
export type Generated = { content: Content; fam: FamilyId; results: Result[]; info: string };

/** Brief in, up to six pages out. Same brief and seed, same pages. */
export function generate(o: Options, extra?: CsvContent): Generated {
  const c = content({ name: o.name, tag: o.tag, sub: o.sub, features: o.features, extra });
  const txt = `${o.name} ${o.sub} ${o.tag}`;
  const [hue, m] = mood(txt);
  const fam: FamilyId = o.style === 'auto' ? famFor(m, txt) : o.style;
  const cands = build(fam, o.goal, o.seed);
  const lc = o.colour ? hex2lch(o.colour) : null, base = lc ? Math.round(lc.H) : hue;
  const results = cands.map((cand, i) => ({ cand, page: page(c, cand, fam, (base + (lc ? 0 : SHIFTS[i]!) + 360) % 360, o.dark, lc ? lc.C : null) }));
  const info = (lc ? `Your colour (hue ${base})` : `Matched mood: ${m} (hue ${hue})`) + ` · style: ${FAM[fam].n} · ${results.length} distinct picks`;
  return { content: c, fam, results, info };
}

/** Applies an imported content CSV to the brief: like the demo, the CSV's name, headline, description and
 * features (three or more) replace the form fields; stats, quotes, plans, questions, logos and the button go in `extra`. */
export function applyCsv(o: Options, text: string): { opts: Options; extra: CsvContent } {
  const x = fromCsv(parseCsv(text.replace(/^﻿/, '')));
  const opts = { ...o };
  if (x.name) opts.name = x.name.slice(0, 300);
  if (x.tag) opts.tag = x.tag.slice(0, 300);
  if (x.sub) opts.sub = x.sub.slice(0, 1000);
  if (x.feats.length >= 3) opts.features = x.feats.slice(0, 6).map(f => f.join(': ')).join('\n').slice(0, 4000);
  return { opts, extra: x };
}

export const uigen: ToolDef<Options> = {
  id: 'uigen',
  engines: ['html-to-image'],
  accepts: ['.csv', 'text/csv'],
  limits: { maxBytes: 1048576, maxFiles: 1 },
  optionsSchema: Options,
  /** A brief (and, optionally, a content CSV) in, the chosen page as one HTML file out. The page adds the
   * embedded fonts and the PNG export, which need the browser. */
  async pipeline(_ctx, files, opts) {
    checkInput(this, files);
    let o = Options.parse(opts), extra: CsvContent | undefined;
    if (files[0]) ({ opts: o, extra } = applyCsv(o, new TextDecoder().decode(files[0].bytes)));
    const g = generate(o, extra);
    const r = g.results[o.pick];
    if (!r) throw new ToolError('No page could be made from this brief.');
    return {
      files: [{ name: fileBase(o.name) + '-page.html', type: 'text/html', bytes: new TextEncoder().encode(exportDoc(g.content, r.page)) }],
      message: `${g.results.length} pages made. Saved option ${o.pick + 1}.`,
      kind: 'ok',
      stats: { pages: g.results.length, sections: r.cand.secs.length },
    };
  },
};
