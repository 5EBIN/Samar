// Business-type recipes (Sebin, 2026-12-13, group 3). Rules only: each recipe names the sections a page for that
// business should carry, the order rules between them, the page shapes (macrostructures) and looks (families) that
// suit it, and its own headings. No trained model composes or ranks pages; blink-8M only matches a free-text brief
// to a type and a family (match.ts), never scores layouts (patent watch, handoff §21).
import type { TypeId } from './types';

/** Aesthetic families (the surface): ten, from the dev.to "6 theme families" idea extended for local businesses.
 * Group 7 builds each as its own type pair, colour logic, density, shapes and motif; until then each renders with
 * the nearest of the three built styles (`surface`). */
export const FAMILY_IDS = ['minimal', 'swiss', 'editorial', 'bold', 'playful', 'boutique', 'utility', 'elegant-dark', 'organic', 'retro'] as const;
export type FamilyKey = (typeof FAMILY_IDS)[number];
export const FAMILIES: Record<FamilyKey, { name: string; surface: 'clean' | 'editorial' | 'bold' }> = {
  minimal: { name: 'Minimal', surface: 'clean' }, swiss: { name: 'Swiss', surface: 'clean' }, editorial: { name: 'Editorial', surface: 'editorial' },
  bold: { name: 'Bold', surface: 'bold' }, playful: { name: 'Playful', surface: 'bold' }, boutique: { name: 'Boutique-warm', surface: 'editorial' },
  utility: { name: 'Utility-local', surface: 'clean' }, 'elegant-dark': { name: 'Elegant-dark', surface: 'editorial' },
  organic: { name: 'Organic', surface: 'clean' }, retro: { name: 'Retro', surface: 'bold' },
};

/** Macrostructures (the page shape), after Hallmark's page structures: each fixes hero placement, body composition,
 * section order, dividers, image treatment and reveal pattern. Built in group 7; the recipes name them now. */
export const MACRO_IDS = ['poster', 'split-story', 'bento', 'editorial-column', 'magazine-grid', 'colour-bands', 'card-stack', 'timeline',
  'menu-board', 'service-list', 'gallery-wall', 'schedule', 'curriculum', 'product-tour', 'local-card', 'long-letter', 'pricing-led', 'proof-wall'] as const;
export type MacroId = (typeof MACRO_IDS)[number];
export const MACRO_NAMES: Record<MacroId, string> = {
  poster: 'Poster', 'split-story': 'Split story', bento: 'Bento', 'editorial-column': 'Editorial column', 'magazine-grid': 'Magazine grid',
  'colour-bands': 'Colour bands', 'card-stack': 'Card stack', timeline: 'Timeline', 'menu-board': 'Menu board', 'service-list': 'Service list',
  'gallery-wall': 'Gallery wall', schedule: 'Schedule', curriculum: 'Curriculum', 'product-tour': 'Product tour', 'local-card': 'Local card',
  'long-letter': 'Long letter', 'pricing-led': 'Pricing first', 'proof-wall': 'Proof wall',
};

/** Sections a recipe can ask for (the optional middle of the page). */
export type Part = 'logos' | 'about' | 'stats' | 'feat' | 'items' | 'gallery' | 'quote' | 'price' | 'faq' | 'visit';
export type Recipe = {
  /** Sections the page should carry: always placed when the brief fills them, and named first in "add … for more". */
  required: Part[];
  /** Order rules: in each pair the first section comes before the second whenever a page has both. */
  order: [Part, Part][];
  macros: MacroId[];
  fams: FamilyKey[];
  copy: { feat: string; cta: (name: string) => string; quote: string };
};

export const RECIPES: Record<TypeId, Recipe> = {
  cafe: { required: ['items', 'visit', 'gallery'], order: [['items', 'feat'], ['items', 'gallery']], macros: ['menu-board', 'local-card', 'gallery-wall', 'split-story'],
    fams: ['boutique', 'organic', 'playful'], copy: { feat: 'Why people stay', cta: n => `Come by ${n}`, quote: 'What regulars say' } },
  restaurant: { required: ['items', 'visit', 'gallery'], order: [['items', 'feat'], ['gallery', 'quote']], macros: ['menu-board', 'poster', 'gallery-wall', 'editorial-column'],
    fams: ['elegant-dark', 'editorial', 'boutique'], copy: { feat: 'The table', cta: n => `Book a table at ${n}`, quote: 'From our guests' } },
  clinic: { required: ['feat', 'visit', 'faq'], order: [['feat', 'items'], ['about', 'feat']], macros: ['service-list', 'schedule', 'card-stack', 'local-card'],
    fams: ['minimal', 'utility', 'swiss'], copy: { feat: 'Care we offer', cta: n => `Book a visit at ${n}`, quote: 'From our patients' } },
  salon: { required: ['items', 'gallery', 'visit'], order: [['items', 'gallery']], macros: ['service-list', 'gallery-wall', 'split-story', 'menu-board'],
    fams: ['boutique', 'elegant-dark', 'minimal'], copy: { feat: 'What we do', cta: n => `Book at ${n}`, quote: 'From our clients' } },
  shop: { required: ['items', 'quote'], order: [['items', 'feat'], ['quote', 'faq']], macros: ['product-tour', 'magazine-grid', 'card-stack', 'bento'],
    fams: ['playful', 'boutique', 'retro'], copy: { feat: 'Why shop here', cta: n => `Shop ${n}`, quote: 'From our customers' } },
  gym: { required: ['feat', 'price'], order: [['feat', 'price'], ['stats', 'feat']], macros: ['schedule', 'colour-bands', 'poster', 'pricing-led'],
    fams: ['bold', 'utility', 'retro'], copy: { feat: 'How we train', cta: n => `Train at ${n}`, quote: 'From our members' } },
  tutor: { required: ['about', 'items', 'faq'], order: [['about', 'items'], ['items', 'price']], macros: ['curriculum', 'timeline', 'card-stack', 'service-list'],
    fams: ['playful', 'utility', 'minimal'], copy: { feat: 'How we teach', cta: n => `Start with ${n}`, quote: 'From parents and students' } },
  event: { required: ['items', 'visit', 'faq'], order: [['items', 'faq'], ['gallery', 'quote']], macros: ['poster', 'schedule', 'timeline', 'colour-bands'],
    fams: ['bold', 'retro', 'playful'], copy: { feat: "What's on", cta: n => `Join us at ${n}`, quote: 'From last time' } },
  portfolio: { required: ['gallery', 'quote'], order: [['gallery', 'feat'], ['gallery', 'quote']], macros: ['gallery-wall', 'magazine-grid', 'editorial-column', 'long-letter'],
    fams: ['editorial', 'swiss', 'minimal'], copy: { feat: 'What I do', cta: n => `Work with ${n}`, quote: 'From clients' } },
  saas: { required: ['feat', 'price', 'faq'], order: [['feat', 'price'], ['logos', 'feat']], macros: ['product-tour', 'bento', 'pricing-led', 'proof-wall'],
    fams: ['minimal', 'swiss', 'bold'], copy: { feat: 'What you get', cta: n => `Get started with ${n}`, quote: 'From teams using it' } },
  agency: { required: ['feat', 'quote', 'logos'], order: [['feat', 'quote'], ['gallery', 'quote']], macros: ['magazine-grid', 'editorial-column', 'proof-wall', 'split-story'],
    fams: ['swiss', 'editorial', 'bold'], copy: { feat: 'What we do', cta: n => `Start a project with ${n}`, quote: 'From our clients' } },
  nonprofit: { required: ['about', 'stats'], order: [['about', 'feat'], ['stats', 'feat']], macros: ['long-letter', 'colour-bands', 'timeline', 'split-story'],
    fams: ['organic', 'utility', 'editorial'], copy: { feat: 'What we do', cta: n => `Help ${n}`, quote: 'From the people we work with' } },
};

/** True when a plan (the middle sections, in order) keeps every order rule of the recipe. */
export const keepsOrder = (r: Recipe, plan: readonly string[]) =>
  r.order.every(([a, b]) => { const i = plan.indexOf(a), j = plan.indexOf(b); return i < 0 || j < 0 || i < j; });
