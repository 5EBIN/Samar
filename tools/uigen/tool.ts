// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text (brief matching, icons, content routing, section-type matching). Layout choice
// stays with hand-written rules, the energy score, fingerprint diversity and the gates.
import { z } from 'zod';
import { parseCsv } from '@/lib/csv';
import { checkInput, ToolError, type ToolDef } from '../types';
import { TONES, type Tone } from './brief';
import { choose, fpKey } from './compose';
import { isViolet, type Fingerprint } from './look';
import { FAMILIES, FAMILY_IDS, MACRO_IDS, MACRO_NAMES, RECIPES, type FamilyKey, type Part } from './recipes';
import { SAMPLES, TYPE_IDS, type TypeId } from './types';
import {
  content, exportDoc, featuresText, fileBase, fromCsv, GOALS, hex2lch, missing, mood,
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
  /** The look (surface): Match the business, or one of the ten families. 'clean', the demo's style, is read as
   * Minimal, which replaced it (group 7). */
  style: z.preprocess(v => (v === 'clean' ? 'minimal' : v), z.enum(['auto', ...FAMILY_IDS])),
  /** The page shape (macrostructure): Match the business, or one of the eighteen. */
  shape: z.enum(['auto', ...MACRO_IDS]).default('auto'),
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
export const DEFAULTS: Options = { ...sampleFields('cafe'), button: '', tone: 'auto', style: 'auto', shape: 'auto', colour: null, dark: false, seed: 7, pick: 0 };
export const EMPTY: Options = { ...DEFAULTS, name: '', tag: '', sub: '', features: '', area: '', hours: '', items: '', audience: '', langs: '' };
/** The next set of pages: the demo's "More options" step. */
export const nextSeed = (s: number) => s * 48271 % 2147483647;
/** Hue offsets per option. All zero since 12-14 (Sebin): every option and every CTA uses the brand colour; options
 * differ in scheme, family and shape, and the one harmony colour (look.ts) is the only other hue. */
export const SHIFTS = [0, 0, 0, 0, 0, 0];

const list = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} or ${x.at(-1)}` : x[0] ?? 'more content');
export type Result = { cand: Candidate; page: Page; fp: Fingerprint; order: Part[] };
export type Generated = { content: Content; fam: FamilyId; family: FamilyKey; results: Result[]; info: string };

/** A hue for each business type, used when the brief has no mood words (it was one blue-violet for everyone). */
export const TYPE_HUE: Record<TypeId, number> = { cafe: 45, restaurant: 30, clinic: 175, salon: 355, shop: 25, gym: 15, tutor: 95, event: 340, portfolio: 60, saas: 170, agency: 25, nonprofit: 140 };
/** No indigo or violet unless it is the user's own colour (group 7): a mood hue in that band moves to blue or pink. */
export const safeHue = (h: number) => (isViolet(h) ? (h < 292 ? 240 : 345) : h);
/** Option i's hue: shifted so the six differ in colour too, never into the violet band. */
export const shiftHue = (base: number, i: number) => {
  const s = SHIFTS[i] ?? 0, up = (base + s + 360) % 360, down = (base - s + 360) % 360;
  return !isViolet(up) ? up : !isViolet(down) ? down : base;
};

/** Brief in, up to six pages out, each with its own fingerprint (shape, surface, hero, grid, type pair, colour scheme);
 * two pages share at most three of the six. `avoid` holds the fingerprints this session has shown, so More options
 * never brings one back. Same brief, seed and avoid set, same pages. */
/** `hints` are blink-8M's icon picks for features no keyword fits (icons.ts iconHints), when the page has them. */
export function generate(opts: OptionsIn, extra?: CsvContent, media?: Media | Img | null, avoid?: ReadonlySet<string>, hints?: Record<string, string | null>): Generated {
  const o = Options.parse(opts);
  const md: Media = media && 'src' in media ? { photos: [media], logo: null } : media ?? { photos: [], logo: null };
  const c = content({ ...o, photos: md.photos, logo: md.logo, extra, iconHints: hints });
  const txt = `${o.name} ${o.sub} ${o.tag} ${o.audience}`;
  const [hue, m] = mood(txt);
  const fk = familyFor(o.style, o.tone, o.type);
  const lc = o.colour ? hex2lch(o.colour) : null;
  const base = lc ? Math.round(lc.H) : m === 'neutral' ? TYPE_HUE[o.type] : safeHue(hue);
  const fixed = o.style !== 'auto', shape = o.shape === 'auto' ? null : o.shape;
  const picks = choose(c, { family: fixed ? fk : null, families: [fk, ...RECIPES[o.type].fams], wild: wildFor(o.type, fk, avoid), macro: shape, dark: o.dark, seed: o.seed, avoid,
    hue: i => (lc ? base : shiftHue(base, i)), chroma: lc ? lc.C : null });
  const results = picks.map(p => ({ cand: p.cand, page: p.page, fp: p.fp, order: p.order }));
  const used = [...new Set(results.map(r => FAMILIES[r.fp.family].name))];
  const n = results.length;
  const fewer = n >= 6 ? ''
    : avoid?.size ? `. Only ${n} more ${n === 1 ? 'page differs' : 'pages differ'} from the ones you have seen; set the shape or style to Match for more`
    : fixed && shape ? `. Only ${n} different ${n === 1 ? 'page fits' : 'pages fit'} with both the shape and the style fixed; set either to Match for more`
    : `. Only ${n} different ${n === 1 ? 'page fits' : 'pages fit'} this brief; add ${list(missing(c))} for more`;
  const info = (lc ? `Your colour (hue ${base})` : m === 'neutral' ? `Colour for the business type (hue ${base})` : `Matched mood: ${m} (hue ${base})`)
    + ` · style: ${fixed ? FAMILIES[fk].name : used.join(', ') || FAMILIES[fk].name}` + (shape ? ` · shape: ${MACRO_NAMES[shape]}` : '') + ` · ${n} distinct picks`
    + fewer + (fewer ? '.' : '') + (c.left.length ? `${fewer ? ' ' : '. '}Left out: ${c.left.join('; ')}.` : '');
  return { content: c, fam: FAMILIES[fk].surface, family: fk, results, info };
}
/** The wildcard family for a set (Sebin, 12-14): the type's best-fitting outsider not yet shown this session, so More
 * options brings the next one; when all have been shown, the round starts again. */
export function wildFor(type: TypeId, fk: FamilyKey, avoid?: ReadonlySet<string>): FamilyKey | null {
  const shown = new Set([...(avoid ?? [])].map(k => k.split('|')[1]));
  const list = RECIPES[type].wild.filter(f => f !== fk && !RECIPES[type].fams.includes(f));
  return list.find(f => !shown.has(f)) ?? list[0] ?? null;
}
/** The session's shown fingerprints plus these results', for the next More options. */
/** The session's shown pages: each fingerprint key, and (group 11) an `order:` entry with its section order, so More
 * options can keep its new pages apart from the shown ones on all seven axes. */
export const seenWith = (seen: ReadonlySet<string>, g: Generated) => new Set([...seen, ...g.results.flatMap(r => [fpKey(r.fp), `order:${fpKey(r.fp)}#${r.order.join('>')}`])]);

/** Tone words to families. */
export const TONE_FAMILY: Record<Exclude<Tone, 'auto'>, FamilyKey> = { playful: 'playful', bold: 'bold', elegant: 'elegant-dark', calm: 'boutique', friendly: 'organic', professional: 'minimal' };
/** The look: the user's pick, else the tone, else the recipe's first family for the business type. */
export const familyFor = (style: Options['style'], tone: Tone, type: TypeId): FamilyKey =>
  style !== 'auto' ? style : tone !== 'auto' ? TONE_FAMILY[tone] : RECIPES[type].fams[0]!;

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
