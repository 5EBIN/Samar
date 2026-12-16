// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text. This file reads the user's own extra text and says where it could go.
//
// Where an extra block of the user's text goes (Sebin, item 1, 2026-12-15, option C upgraded), in this order:
// 1. cue-word rules, as the business-type word lists do;
// 2. a softmax head over blink-8M (head.ts), when its top probability is at least the head's `sure`;
// 3. otherwise nothing: the block's dropdown shows "Choose" and the block is not placed until the user picks.
// Every extra block is shown with its section and page dropdowns, filled or not, so nothing is placed unseen.
import { predict, type Head } from '@/engines/static-embed/head';
import { PAGE_SETS, TEXT_PAGE, type PageKind, type TextType } from './route';
import type { TypeId } from './types';

export type By = 'rule' | 'model' | 'none';
export type Placed = { page: PageKind | null; pageBy: By; pageP: number; type: TextType | null; typeBy: By; typeP: number };

const has = (re: RegExp, t: string) => re.test(t);
const lines = (t: string) => t.split('\n').map(l => l.trim()).filter(Boolean);

/** Section-type cue words. Each needs words that rarely mean anything else; order matters (first match wins). */
export function cueType(text: string): TextType | null {
  const t = text.toLowerCase(), ls = lines(text);
  if (ls.length >= 2 && ls.every(l => /^(?:\d+[.):]\s|step\s*\d|first\b|then\b|next\b|finally\b)/i.test(l))) return 'steps';
  // A question someone asks: four words or more, or answered with yes or no ("Coming by bus? Lines 8 and 27 stop at the
  // corner" is a lead-in, not a question).
  const q = /^([^.!?]{3,120})\?\s*(.*)$/s.exec(text.trim());
  if (q && ((q[1]!.match(/\S+/g) ?? []).length >= 4 || /^(yes|no|usually|sometimes|only|not)\b/i.test(q[2]!))) return 'faq';
  if (has(/\b(\d+\s?%|\d+\s?percent|half price|two for one|buy \w+ (and )?get|free (gift|delivery|class|dessert|coffee|drink)|no joining fee|eat (for )?free|happy hour)\b/, t)) return 'offer';
  if (has(/\b(cancel(l?ation)?s?|refunds?|non-refundable|late arrivals?|must (be|bring|pay|stay|have)|not allowed|deposit|in advance|bring your|please (arrive|bring|note|give)|card only|no (cash|pets|dogs|outside food)|not (inside|allowed|accepted|returned|refundable))\b/, t)) return 'policy';
  if (has(/\b(car park|parking|metro|tram|bus (stop|station|lines?)|lift|elevator|entrance|ramp|step-free|wheelchair|floor|exit \d)\b/, t)) return 'visit';
  // "Across the road", "next to the", "opposite" say where the business is only when the text opens with them or says
  // "we"/"us" first ("Find us opposite the library"). v4 miss: "baked by the owner's brother across the road" is about
  // the pastries, not directions.
  if (has(/^(across|next to|opposite)\b|\b(we|we're|us|located)\b[^.]*?\b(across (the road|from)|next to the|opposite)\b/, t)) return 'visit';
  // A staff word after "from", "by", "of" or "with" names who makes an item ("a pastry from our baker"), not the team
  // (v4 miss); "meet our baker" and "our baker trained in Lyon" still count.
  if (has(/\b(founded|since (19|20)\d\d|(opened|began|started|set up)( [a-z ]{0,30})? in (19|20)\d\d|our (story|history)|it (all )?(started|began))\b/, t)) return 'story';
  if (has(/\b(meet (the|our)|(?<!\b(?:from|by|of|with) )our (chef|head chef|baristas?|doctors?|nurses?|bakers?|coaches|teachers|stylists|team)|(is|are) led by|trained (in|as|at))\b/, t)) return 'team';
  if (has(/^(for|ideal for|perfect for|great for|made for|suitable for)\b|\b(our (customers|patients|students|clients) are)\b/, t)) return 'audience';
  return null;
}

/** Page cue words, only for pages the site has. `items` are the site's own item names (its menu or services). */
export function cuePage(text: string, set: readonly PageKind[], items: readonly string[] = []): PageKind | null {
  const t = text.toLowerCase(), on = (p: PageKind) => (set.includes(p) ? p : null);
  const ty = cueType(text);
  if (ty === 'faq') return on('faq') ?? null;
  if (ty === 'visit') return on('visit');
  if (ty === 'story' || ty === 'team') return on('about');
  if (has(/\b(whatsapp|call us|message us|book by phone|contact form|reserve a table)\b/, t)) return on('visit');
  // No item-name rule: on the v1 set it sent "Regulars say it's the best flat white in the city" to the menu page.
  void items;
  return null;
}

export type Heads = { type: Head; page: Head };
/** Where one block goes: rules, then the heads, else unplaced. `vec` is the block's blink-8M vector (whole text). */
export function placeBlock(text: string, vec: Float32Array, set: readonly PageKind[], heads: Heads, items: readonly string[] = []): Placed {
  let type: TextType | null = cueType(text), typeBy: By = type ? 'rule' : 'none', typeP = type ? 1 : 0;
  if (!type) {
    const r = predict(heads.type, vec);
    typeP = r.p;
    if (r.p >= heads.type.sure) { type = r.label as TextType; typeBy = 'model'; }
  }
  let page: PageKind | null = cuePage(text, set, items), pageBy: By = page ? 'rule' : 'none', pageP = page ? 1 : 0;
  if (!page) {
    const allow = heads.page.classes.filter(c => set.includes(c as PageKind));
    if (allow.length) {
      const r = predict(heads.page, vec, allow);
      pageP = r.p;
      if (r.p >= heads.page.sure) { page = r.label as PageKind; pageBy = 'model'; }
    }
  }
  return { page, pageBy, pageP: Math.round(pageP * 1e4) / 1e4, type, typeBy, typeP: Math.round(typeP * 1e4) / 1e4 };
}

/** Places several blocks: at most `cap` per page by the rules and the heads (most sure first); a page over its cap
 *  leaves the rest unplaced. A block the user already placed keeps its page and counts towards the cap. */
export function placeBlocks(texts: string[], vecs: Float32Array[], t: TypeId | null, heads: Heads, items: readonly string[] = [], fixed: (PageKind | null)[] = [], cap = 3): Placed[] {
  const set = t ? PAGE_SETS[t] : (['home', 'offer', 'about', 'visit'] as PageKind[]);
  const out = texts.map((x, i) => placeBlock(x, vecs[i]!, set, heads, items));
  const used = new Map<PageKind, number>();
  texts.forEach((_, i) => { const f = fixed[i]; if (f && set.includes(f)) { out[i] = { ...out[i]!, page: f, pageBy: 'rule', pageP: 1 }; used.set(f, (used.get(f) ?? 0) + 1); } });
  const order = out.map((p, i) => ({ p, i })).filter(x => x.p.page && !fixed[x.i]).sort((a, b) => b.p.pageP - a.p.pageP || a.i - b.i);
  for (const { p, i } of order) {
    const n = used.get(p.page!) ?? 0;
    if (n >= cap) out[i] = { ...p, page: null, pageBy: 'none' }; else used.set(p.page!, n + 1);
  }
  return out;
}

/** The pages a section type may go on, for the page dropdown's order (the type's usual pages first). */
export const pageChoices = (type: TextType | null, set: readonly PageKind[]) =>
  type ? [...TEXT_PAGE[type].filter(p => set.includes(p)), ...set.filter(p => !TEXT_PAGE[type].includes(p))] : [...set];
