import { z } from 'zod';
import { parseCsv } from '@/lib/csv';
import { checkInput, ToolError, type ToolDef } from '../types';
import { TONES, type Tone } from './brief';
import { FAMILIES, FAMILY_IDS, RECIPES, type FamilyKey } from './recipes';
import { SAMPLES, TYPE_IDS, type TypeId } from './types';
import {
  build, content, exportDoc, FAM, famFor, featuresText, fileBase, fromCsv, GOALS, hex2lch, missing, mood, page,
  type Candidate, type Content, type CsvContent, type FamilyId, type Goal, type Img, type Page,
} from './gen';

export const MAX_SEED = 2147483646;
export const Options = z.object({
  /** Business type: picks the sample brief (and the recipe). */
  type: z.enum(TYPE_IDS),
  name: z.string().max(300),
  tag: z.string().max(300),
  sub: z.string().max(1000),
  features: z.string().max(4000),
  goal: z.enum(GOALS as [Goal, ...Goal[]]),
  /** The brief's own button text; empty uses the goal's (Start free, Contact us). */
  button: z.string().max(40),
  // The fuller brief (Sebin, 2026-12-13, group 2). All optional: empty adds nothing to the page.
  area: z.string().max(300).default(''),
  hours: z.string().max(2000).default(''),
  phone: z.string().max(60).default(''),
  email: z.string().max(200).default(''),
  address: z.string().max(400).default(''),
  items: z.string().max(6000).default(''),
  audience: z.string().max(600).default(''),
  tone: z.enum(TONES).default('auto'),
  social: z.string().max(3000).default(''),
  langs: z.string().max(300).default(''),
  /** The look: Match the brief, one of the ten families, or 'clean' (the demo's style, kept for old CSVs and tests). */
  style: z.enum(['auto', 'clean', ...FAMILY_IDS]),
  colour: z.string().regex(/^#[0-9a-f]{6}$/i).nullable(),
  dark: z.boolean(),
  seed: z.number().int().min(1).max(MAX_SEED),
  pick: z.number().int().min(0).max(5),
}).strict();
export type Options = z.infer<typeof Options>;
export type OptionsIn = z.input<typeof Options>;
/** The pictures of a brief: they stay in the browser (the pipeline takes none). */
export type Media = { photos: Img[]; logo: Img | null };

/** The brief fields of a type's sample (labelled as a sample in the form). */
export const sampleFields = (t: TypeId) => { const s = SAMPLES[t]; return { type: t, name: s.name, tag: s.tag, sub: s.sub, features: s.feats.map(f => f.join(': ')).join('\n'), goal: s.goal,
  area: s.area ?? '', hours: s.hours ?? '', items: s.items ?? '', audience: s.audience ?? '', phone: '', email: '', address: '', social: '', langs: s.langs ?? '' }; };
/** Brief fields a sample sets; while all still match, the form holds the sample. */
const SAMPLE_KEYS = ['name', 'tag', 'sub', 'features', 'area', 'hours', 'items', 'audience', 'langs'] as const;
/** True while the form still holds the sample of its type. */
export const isSample = (o: Pick<Options, 'type' | (typeof SAMPLE_KEYS)[number]>) => { const s = sampleFields(o.type); return SAMPLE_KEYS.every(k => o[k] === s[k]); };
/** The form opens on the café sample (labelled as a sample); EMPTY is the cleared form. */
export const DEFAULTS: Options = { ...sampleFields('cafe'), button: '', tone: 'auto', style: 'auto', colour: null, dark: false, seed: 7, pick: 0 };
export const EMPTY: Options = { ...DEFAULTS, name: '', tag: '', sub: '', features: '', area: '', hours: '', items: '', audience: '', langs: '' };
/** The next set of pages: the demo's "More options" step. */
export const nextSeed = (s: number) => s * 48271 % 2147483647;
/** Hue offsets per option when the colour comes from the brief, so the six pages differ in colour too. */
export const SHIFTS = [0, 0, 12, -12, 24, -24];

const list = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} or ${x.at(-1)}` : x[0] ?? 'more content');
export type Result = { cand: Candidate; page: Page };
export type Generated = { content: Content; fam: FamilyId; family: FamilyKey | 'clean'; results: Result[]; info: string };

/** Brief in, up to six pages out. Same brief and seed, same pages. Fewer than six only where the content allows no
 * more, and the info line says what would allow more. */
export function generate(opts: OptionsIn, extra?: CsvContent, media?: Media | Img | null): Generated {
  const o = Options.parse(opts);
  const md: Media = media && 'src' in media ? { photos: [media], logo: null } : media ?? { photos: [], logo: null };
  const c = content({ ...o, photos: md.photos, logo: md.logo, extra });
  const txt = `${o.name} ${o.sub} ${o.tag} ${o.audience}`;
  const [hue, m] = mood(txt);
  const fk = familyFor(o.style, o.tone, o.type);
  const fam: FamilyId = fk === 'clean' ? 'clean' : FAMILIES[fk].surface;
  const cands = build(fam, c, o.seed);
  const lc = o.colour ? hex2lch(o.colour) : null, base = lc ? Math.round(lc.H) : hue;
  const results = cands.map((cand, i) => ({ cand, page: page(c, cand, fam, (base + (lc ? 0 : SHIFTS[i]!) + 360) % 360, o.dark, lc ? lc.C : null, fk) }));
  const info = (lc ? `Your colour (hue ${base})` : `Matched mood: ${m} (hue ${hue})`) + ` · style: ${styleName(fk, fam)} · ${results.length} distinct picks`
    + (results.length < 6 ? `. Only ${results.length} different ${results.length === 1 ? 'page fits' : 'pages fit'} this brief; add ${list(missing(c))} for more.` : '')
    + (c.left.length ? `. Left out: ${c.left.join('; ')}.` : '');
  return { content: c, fam, family: fk, results, info };
}

/** Tone words to families (same built styles as before: playful and bold draw Bold; elegant and calm Editorial;
 * friendly and professional Clean). */
export const TONE_FAMILY: Record<Exclude<Tone, 'auto'>, FamilyKey> = { playful: 'playful', bold: 'bold', elegant: 'elegant-dark', calm: 'boutique', friendly: 'organic', professional: 'minimal' };
/** The look: the user's pick, else the tone, else the recipe's first family for the business type. */
export const familyFor = (style: Options['style'], tone: Tone, type: TypeId): FamilyKey | 'clean' =>
  style !== 'auto' ? style : tone !== 'auto' ? TONE_FAMILY[tone] : RECIPES[type].fams[0]!;
const styleName = (fk: FamilyKey | 'clean', fam: FamilyId) =>
  fk === 'clean' ? FAM.clean.n : FAMILIES[fk].name === FAM[fam].n ? FAM[fam].n : `${FAMILIES[fk].name} (drawn with ${FAM[fam].n} for now)`;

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
  const b = x.brief ?? {};
  if (b.type && (TYPE_IDS as readonly string[]).includes(b.type)) opts.type = b.type as TypeId;
  if (b.tone && (TONES as readonly string[]).includes(b.tone)) opts.tone = b.tone as Options['tone'];
  for (const [k, f, n] of [['area', 'area', 300], ['audience', 'audience', 600], ['languages', 'langs', 300], ['phone', 'phone', 60], ['email', 'email', 200],
    ['address', 'address', 400], ['hours', 'hours', 2000], ['items', 'items', 6000], ['social', 'social', 3000]] as const) if (b[k]) opts[f] = b[k].slice(0, n);
  return { opts, extra: x };
}

export const uigen: ToolDef<Options> = {
  id: 'uigen',
  engines: ['html-to-image', 'static-embed'],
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
