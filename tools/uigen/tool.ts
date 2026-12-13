import { z } from 'zod';
import { parseCsv } from '@/lib/csv';
import { checkInput, ToolError, type ToolDef } from '../types';
import { SAMPLES, TYPE_IDS, type TypeId } from './types';
import {
  build, content, exportDoc, FAM, famFor, featuresText, fileBase, fromCsv, hex2lch, missing, mood, page,
  type Candidate, type Content, type CsvContent, type FamilyId, type Img, type Page,
} from './gen';

export const MAX_SEED = 2147483646;
export const Options = z.object({
  /** Business type: picks the sample brief (and the recipe). */
  type: z.enum(TYPE_IDS),
  name: z.string().max(300),
  tag: z.string().max(300),
  sub: z.string().max(1000),
  features: z.string().max(4000),
  goal: z.enum(['sell', 'lead']),
  /** The brief's own button text; empty uses the goal's (Start free, Contact us). */
  button: z.string().max(40),
  style: z.enum(['auto', 'clean', 'editorial', 'bold']),
  colour: z.string().regex(/^#[0-9a-f]{6}$/i).nullable(),
  dark: z.boolean(),
  seed: z.number().int().min(1).max(MAX_SEED),
  pick: z.number().int().min(0).max(5),
}).strict();
export type Options = z.infer<typeof Options>;

/** The brief fields of a type's sample (labelled as a sample in the form). */
export const sampleFields = (t: TypeId) => { const s = SAMPLES[t]; return { type: t, name: s.name, tag: s.tag, sub: s.sub, features: s.feats.map(f => f.join(': ')).join('\n'), goal: s.goal }; };
/** True while the form still holds the sample of its type. */
export const isSample = (o: Pick<Options, 'type' | 'name' | 'tag' | 'sub' | 'features'>) => { const s = sampleFields(o.type); return o.name === s.name && o.tag === s.tag && o.sub === s.sub && o.features === s.features; };
/** The form opens on the café sample (labelled as a sample); EMPTY is the cleared form. */
export const DEFAULTS: Options = { ...sampleFields('cafe'), button: '', style: 'auto', colour: null, dark: false, seed: 7, pick: 0 };
export const EMPTY: Options = { ...DEFAULTS, name: '', tag: '', sub: '', features: '' };
/** The next set of pages: the demo's "More options" step. */
export const nextSeed = (s: number) => s * 48271 % 2147483647;
/** Hue offsets per option when the colour comes from the brief, so the six pages differ in colour too. */
export const SHIFTS = [0, 0, 12, -12, 24, -24];

const list = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} or ${x.at(-1)}` : x[0] ?? 'more content');
export type Result = { cand: Candidate; page: Page };
export type Generated = { content: Content; fam: FamilyId; results: Result[]; info: string };

/** Brief in, up to six pages out. Same brief and seed, same pages. Fewer than six only where the content allows no
 * more, and the info line says what would allow more. */
export function generate(o: Options, extra?: CsvContent, img?: Img | null): Generated {
  const c = content({ name: o.name, tag: o.tag, sub: o.sub, features: o.features, goal: o.goal, button: o.button, img, extra });
  const txt = `${o.name} ${o.sub} ${o.tag}`;
  const [hue, m] = mood(txt);
  const fam: FamilyId = o.style === 'auto' ? famFor(m, txt) : o.style;
  const cands = build(fam, c, o.seed);
  const lc = o.colour ? hex2lch(o.colour) : null, base = lc ? Math.round(lc.H) : hue;
  const results = cands.map((cand, i) => ({ cand, page: page(c, cand, fam, (base + (lc ? 0 : SHIFTS[i]!) + 360) % 360, o.dark, lc ? lc.C : null) }));
  const info = (lc ? `Your colour (hue ${base})` : `Matched mood: ${m} (hue ${hue})`) + ` · style: ${FAM[fam].n} · ${results.length} distinct picks`
    + (results.length < 6 ? `. Only ${results.length} different ${results.length === 1 ? 'page fits' : 'pages fit'} this brief; add ${list(missing(c))} for more.` : '');
  return { content: c, fam, results, info };
}

/** Applies an imported content CSV to the brief: like the demo, the CSV's name, headline, description and
 * features (three or more) replace the form fields, and so does its button text; stats, quotes, plans, questions and
 * logos go in `extra`. */
export function applyCsv(o: Options, text: string): { opts: Options; extra: CsvContent } {
  const x = fromCsv(parseCsv(text.replace(/^﻿/, '')));
  const opts = { ...o };
  if (x.name) opts.name = x.name.slice(0, 300);
  if (x.tag) opts.tag = x.tag.slice(0, 300);
  if (x.sub) opts.sub = x.sub.slice(0, 1000);
  if (x.feats.length >= 3) opts.features = featuresText(x.feats);
  if (x.button) opts.button = x.button.slice(0, 40);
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
