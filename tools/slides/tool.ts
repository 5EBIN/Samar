// Slide maker (docs/slide-maker.md), behind the `slides` flag (lib/flags.ts) until it is finished. An outline in;
// a deck out. Layout rules are in deck.ts; no model ever chooses, scores or compares layouts (standing rule).
import { z } from 'zod';
import { checkInput, ToolError, type ToolDef } from '../types';
import { checkDeck } from './checks';
import { layoutDeck, makeLook, slideKey, type LayoutCache, type Look } from './deck';
import type { Hints } from './plain';
import { parseOutline, PICKABLE, typedSlides, type SlideType, type TypedSlide } from './outline';
import { printHtml } from './print-html';
import { FAMILY_IDS } from '@/engines/sitegen/recipes';

export const MAX_BYTES = 2 * 1024 * 1024;
export const SAMPLE = `# Northside Clinic
Same-day care, close to home

## Why patients come back
- Same-day appointments
- Parking at the door
- Reminders by text

## "The best clinic I've been to."
— Amira K., patient

## 4,200
patients a year

## How to book
1. Call or message us
2. Pick a time
3. Get a reminder the day before

## Us vs a typical clinic
| | Us | Typical |
|---|---|---|
| Wait | 10 min | 45 min |
| Evening hours | Yes | No |

## Visits per month
chart: bar
| Month | Visits |
|---|---|
| Jan | 310 |
| Feb | 350 |
| Mar | 420 |

## [image] Our new waiting room
Opened in March
`;

const Options = z.object({
  outline: z.string().max(MAX_BYTES).optional(),
  format: z.enum(['markdown', 'text', 'csv']).default('markdown'),
  family: z.enum(FAMILY_IDS).default('minimal'),
  dark: z.boolean().default(false),
  variant: z.number().int().min(0).max(99).default(0),
  /** The user's type picks, by slide position (0 = first slide after the title). */
  types: z.record(z.string(), z.enum(PICKABLE as [SlideType, ...SlideType[]])).default({}),
}).strict();
export type SlideOptions = z.input<typeof Options>;

/** Slides with the user's picks applied: a pick replaces the detected type (rule 5). */
export function withPicks(slides: TypedSlide[], picks: Record<string, SlideType>): TypedSlide[] {
  let k = -1;
  return slides.map(s => { if (s.type === 'title') return s; k++; const p = picks[String(k)]; return p ? { ...s, type: p, forced: p } : s; });
}

export function buildDeck(outline: string, o: { format?: 'markdown' | 'text' | 'csv'; look: Look; types?: Record<string, SlideType>; cache?: LayoutCache; hints?: Hints }) {
  const deck = parseOutline(outline, o.format ?? 'markdown', o.hints);
  const slides = withPicks(typedSlides(deck), o.types ?? {});
  const layout = layoutDeck(slides, o.look, o.cache);
  return { deck, slides, layout, findings: checkDeck(layout.slides) };
}

/** The content hashes buildDeck would use, without laying anything out (to warm the cache first). */
export function deckKeys(outline: string, o: { format?: 'markdown' | 'text' | 'csv'; look: Look; types?: Record<string, SlideType>; hints?: Hints }) {
  return withPicks(typedSlides(parseOutline(outline, o.format ?? 'markdown', o.hints)), o.types ?? {}).map(s => slideKey(s, o.look));
}

export const fileBase = (t: string) => (t.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 60) || 'slides');

export const slides: ToolDef<SlideOptions> = {
  id: 'slides',
  engines: [],
  accepts: ['text/', '.md', '.markdown', '.txt', '.csv'],
  limits: { maxBytes: MAX_BYTES, maxFiles: 1 },
  optionsSchema: Options as unknown as z.ZodType<SlideOptions>,
  /** An outline (typed, or a .md, .txt or .csv file) in; the deck out as one HTML file. */
  async pipeline(_ctx, files, opts) {
    checkInput(this, files);
    const o = Options.parse(opts);
    const text = files[0] ? new TextDecoder().decode(files[0].bytes) : o.outline ?? '';
    const format = files[0]?.name.toLowerCase().endsWith('.csv') ? 'csv' : files[0]?.name.toLowerCase().endsWith('.txt') ? 'text' : o.format;
    const b = buildDeck(text, { format, look: makeLook(o.family, { dark: o.dark, variant: o.variant, seed: o.family }), types: o.types as Record<string, SlideType> });
    if (!b.layout.slides.length) throw new ToolError('The outline has no slides. Start a slide with ## and a title.');
    const html = new TextEncoder().encode(printHtml(b.layout, b.deck.title));
    return {
      files: [{ name: `${fileBase(b.deck.title)}.html`, type: 'text/html', bytes: html }],
      message: `${b.layout.slides.length} ${b.layout.slides.length === 1 ? 'slide' : 'slides'}.`,
      kind: b.findings.length ? 'warn' : 'ok',
      stats: { slides: b.layout.slides.length, findings: b.findings.length },
    };
  },
};
