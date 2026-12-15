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
  /** The three families that suit the type. */
  fams: FamilyKey[];
  /** Families outside that list, best fit first: each set of six carries one of them as a wildcard (Sebin, 12-14). */
  wild: FamilyKey[];
  /** Trust types (health, money, children, charity): no monospace headlines; mono only for labels and body. */
  trust?: true;
  /** Section types each content field may fill (Sebin, 12-14): the features fill "reasons" (heading `copy.feat`), and
   * "steps" (How it works) only where the type allows it and the brief's features read as steps. */
  feats: ('reasons' | 'steps')[];
  copy: { feat: string; featNav: string; cta: (name: string) => string; quote: string };
};

export const RECIPES: Record<TypeId, Recipe> = {
  cafe: { required: ['items', 'visit', 'gallery'], order: [['items', 'feat'], ['items', 'gallery']], macros: ['menu-board', 'local-card', 'gallery-wall', 'split-story'],
    fams: ['boutique', 'organic', 'playful'], wild: ['bold', 'retro', 'editorial', 'elegant-dark', 'minimal'], feats: ['reasons'],
    copy: { feat: 'Why people stay', featNav: 'Why us', cta: n => `Come by ${n}`, quote: 'What regulars say' } },
  restaurant: { required: ['items', 'visit', 'gallery'], order: [['items', 'feat'], ['gallery', 'quote']], macros: ['menu-board', 'poster', 'gallery-wall', 'editorial-column'],
    fams: ['elegant-dark', 'editorial', 'boutique'], wild: ['bold', 'organic', 'retro', 'minimal'], feats: ['reasons'],
    copy: { feat: 'The table', featNav: 'The table', cta: n => `Book a table at ${n}`, quote: 'From our guests' } },
  clinic: { required: ['feat', 'visit', 'faq'], order: [['feat', 'items'], ['about', 'feat']], macros: ['service-list', 'schedule', 'card-stack', 'local-card'],
    fams: ['minimal', 'utility', 'swiss'], wild: ['editorial', 'elegant-dark', 'organic', 'boutique', 'bold'], trust: true, feats: ['reasons'],
    copy: { feat: 'Care we offer', featNav: 'Care', cta: n => `Book a visit at ${n}`, quote: 'From our patients' } },
  salon: { required: ['items', 'gallery', 'visit'], order: [['items', 'gallery']], macros: ['service-list', 'gallery-wall', 'split-story', 'menu-board'],
    fams: ['boutique', 'elegant-dark', 'minimal'], wild: ['editorial', 'playful', 'organic', 'bold'], feats: ['reasons'],
    copy: { feat: 'What we do', featNav: 'What we do', cta: n => `Book at ${n}`, quote: 'From our clients' } },
  shop: { required: ['items', 'quote'], order: [['items', 'feat'], ['quote', 'faq']], macros: ['product-tour', 'magazine-grid', 'card-stack', 'bento'],
    fams: ['playful', 'boutique', 'retro'], wild: ['bold', 'editorial', 'minimal', 'organic'], feats: ['reasons'],
    copy: { feat: 'Why shop here', featNav: 'Why us', cta: n => `Shop ${n}`, quote: 'From our customers' } },
  gym: { required: ['feat', 'price'], order: [['feat', 'price'], ['stats', 'feat']], macros: ['schedule', 'colour-bands', 'poster', 'pricing-led'],
    fams: ['bold', 'utility', 'retro'], wild: ['swiss', 'playful', 'elegant-dark', 'minimal'], feats: ['reasons', 'steps'],
    copy: { feat: 'How we train', featNav: 'Training', cta: n => `Train at ${n}`, quote: 'From our members' } },
  tutor: { required: ['about', 'items', 'faq'], order: [['about', 'items'], ['items', 'price']], macros: ['curriculum', 'timeline', 'card-stack', 'service-list'],
    fams: ['playful', 'utility', 'minimal'], wild: ['organic', 'editorial', 'swiss', 'boutique'], trust: true, feats: ['reasons', 'steps'],
    copy: { feat: 'How we teach', featNav: 'Teaching', cta: n => `Start with ${n}`, quote: 'From parents and students' } },
  event: { required: ['items', 'visit', 'faq'], order: [['items', 'faq'], ['gallery', 'quote']], macros: ['poster', 'schedule', 'timeline', 'colour-bands'],
    fams: ['bold', 'retro', 'playful'], wild: ['editorial', 'elegant-dark', 'organic', 'swiss'], feats: ['reasons', 'steps'],
    copy: { feat: "What's on", featNav: "What's on", cta: n => `Join us at ${n}`, quote: 'From last time' } },
  portfolio: { required: ['gallery', 'quote'], order: [['gallery', 'feat'], ['gallery', 'quote']], macros: ['gallery-wall', 'magazine-grid', 'editorial-column', 'long-letter'],
    fams: ['editorial', 'swiss', 'minimal'], wild: ['bold', 'elegant-dark', 'boutique', 'retro'], feats: ['reasons'],
    copy: { feat: 'What I do', featNav: 'Work', cta: n => `Work with ${n}`, quote: 'From clients' } },
  saas: { required: ['feat', 'price', 'faq'], order: [['feat', 'price'], ['logos', 'feat']], macros: ['product-tour', 'bento', 'pricing-led', 'proof-wall'],
    fams: ['minimal', 'swiss', 'bold'], wild: ['editorial', 'utility', 'playful', 'organic'], feats: ['reasons', 'steps'],
    copy: { feat: 'What you get', featNav: 'Product', cta: n => `Get started with ${n}`, quote: 'From teams using it' } },
  agency: { required: ['feat', 'quote', 'logos'], order: [['feat', 'quote'], ['gallery', 'quote']], macros: ['magazine-grid', 'editorial-column', 'proof-wall', 'split-story'],
    fams: ['swiss', 'editorial', 'bold'], wild: ['elegant-dark', 'retro', 'minimal', 'playful'], feats: ['reasons', 'steps'],
    copy: { feat: 'What we do', featNav: 'What we do', cta: n => `Start a project with ${n}`, quote: 'From our clients' } },
  nonprofit: { required: ['about', 'stats'], order: [['about', 'feat'], ['stats', 'feat']], macros: ['long-letter', 'colour-bands', 'timeline', 'split-story'],
    fams: ['organic', 'utility', 'editorial'], wild: ['minimal', 'boutique', 'swiss', 'bold'], trust: true, feats: ['reasons', 'steps'],
    copy: { feat: 'What we do', featNav: 'What we do', cta: n => `Help ${n}`, quote: 'From the people we work with' } },
};

/** True when a plan (the middle sections, in order) keeps every order rule of the recipe. */
export const keepsOrder = (r: Recipe, plan: readonly string[]) =>
  r.order.every(([a, b]) => { const i = plan.indexOf(a), j = plan.indexOf(b); return i < 0 || j < 0 || i < j; });

/** Section types: what each middle section is, as declared on the page (data-sec), per content field (data-f). */
export type SecType = 'reasons' | 'steps' | 'menu' | 'services' | 'about' | 'numbers' | 'reviews' | 'pricing' | 'questions' | 'visit' | 'photos' | 'logos';
/** Which section types each content field may fill for a business type (Sebin, 12-14). */
export const fieldSecs = (t: TypeId | null): Record<string, SecType[]> => ({
  feats: t ? RECIPES[t].feats : ['reasons', 'steps'], items: t === 'cafe' || t === 'restaurant' ? ['menu'] : ['services'], audience: ['about'],
  stats: ['numbers'], quotes: ['reviews'], plans: ['pricing'], faqs: ['questions'], visit: ['visit'], gallery: ['photos'], logos: ['logos'],
});
