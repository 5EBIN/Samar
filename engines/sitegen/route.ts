// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text (brief matching, icons, content routing, section-type matching). Layout choice
// stays with hand-written rules, the energy score, fingerprint diversity and the gates.
//
// Website maker (group 11, part 6B and 6C). Two text-only matches with blink-8M, both against anchor sentences
// written for Localkit:
// - section type: which kind of section a piece of the user's own text is ("How it works", "Who it's for", ...);
//   below SURE the page's rule default is used;
// - page: which page of the site a piece of extra text belongs on; below SURE the tool asks the user.
// Neither match sees a layout, a design or a candidate page.
import { clauses, SURE, TYPE_ANCHORS } from './match';
import { RECIPES } from './recipes';
import type { Content } from './gen';
import { COPY, type TypeId } from './types';

/** Section types a piece of the user's own text can become. */
export const TEXT_TYPES = ['steps', 'reasons', 'audience', 'story', 'team', 'visit', 'policy', 'offer', 'faq'] as const;
export type TextType = (typeof TEXT_TYPES)[number];

/** Headings: the recipe's own where it has one, neutral otherwise. */
export const textHead = (k: TextType, t: TypeId | null): string => ({
  steps: 'How it works', reasons: COPY.featHead(t), audience: COPY.aboutHead(t), story: 'Our story', team: 'Who we are',
  visit: 'Getting here', policy: 'Good to know', offer: 'Offers', faq: 'Questions',
} satisfies Record<TextType, string>)[k];

export const TEXT_ANCHORS: Record<TextType, string[]> = {
  steps: ['Book a time, come in, and we take care of the rest.', 'Choose a class, sign up online and turn up ten minutes early.', 'We pick up your order, clean it and deliver it the next day.', 'Walk in, take a ticket and wait to be called.', 'Send us your details, we call you back and agree a plan.', 'You order at the counter, we bring it to your table.', 'Pay online, get a confirmation email and show it at the door.', 'Try a free first session, then choose a plan that suits you.',
    'First you book online, then you come in, and finally you get the result.', 'How it works: pick, pay, collect.', 'Order on the app, we prepare it, you pick it up.',
    'step by step', 'you choose, we prepare, you collect', 'sign up, then start', 'we send a quote, then we begin the work', 'first you, then we', 'and then collect it', 'we cook it and bring it to you', 'register, try it, then pay', 'then we confirm by email'],
  reasons: ['Kind staff, clean rooms and clear advice every time.', 'Teachers who care, small groups and regular feedback.', 'Quick service, no long waits and honest prices.', 'Good food, generous portions and a warm welcome.', 'Experienced doctors who take time to listen.', 'Quality products, fair prices and friendly help.', 'We keep our promises and finish on time.', 'Everything is made fresh, nothing comes from a packet.',
    'Why people choose us: we are quick, friendly and good value.', 'What makes us different from the others.', 'Reasons to come back: great quality and fair prices.',
    'fresh, friendly and good value', 'fair prices and quality', 'short waits and good care', 'made by hand with care', 'people love our', 'open late and kind staff', 'small classes and clear progress'],
  audience: ['We look after children, adults and older people.', 'Our patients are office workers, students and retired people.', 'For anyone who wants to get fit without the crowds.', 'Brides, grooms and their families.', 'Ideal for remote workers and freelancers.', 'Families with young children are very welcome.', 'Made for people who are new to the city.', 'Our students range from age six to sixty.',
    'Who it is for: families, students and people who work nearby.', 'Perfect for anyone new to the area or looking for a regular spot.',
    'ideal for people who', 'perfect for couples', 'made for small teams', 'suitable for beginners', 'great for kids', 'for students and families', 'our customers are', 'we help people who', 'built for businesses', 'for anyone who loves', 'for people who want to', 'teenagers and adults', 'young families and first-time buyers', 'for clinics and small offices'],
  story: ['Three generations of our family have run this shop.', 'We were the first gym in the area when we opened in 2001.', "Our grandmother's recipes are still used today.", 'It all started at a market stall in 2012.', 'We have been part of this neighbourhood for twenty years.', 'After years abroad, we came home to open our own place.',
    'We started in 2015 in a small kitchen and grew from there.', 'Our story began when two friends opened a shop together.', 'Founded by a family who wanted to bring something new to the neighbourhood.',
    'opened in 1990', 'founded in 2005', 'since 1987', 'it started with one', 'our history', 'began as a small', 'opened her own', 'years later we moved', 'began as a hobby', 'turned it into a business'],
  team: ['Our two nurses and three doctors work in shifts.', 'The shop is run by Sara, who trained as a goldsmith.', 'Meet the coaches: all certified and friendly.', 'Our stylists have trained in London and Milan.', 'The kitchen is led by our head chef and her team.', 'Our teachers are qualified and experienced.',
    'Meet the team: our doctors, nurses and front desk staff.', 'The people behind the work: our founder, our chef and our staff.',
    'meet our team', 'our chef trained in', 'our doctors are specialists', 'qualified trainers and certified coaches', 'years of experience', 'our founder', 'designers and developers', 'our head barista', 'our staff speak', 'receptionists and nurses'],
  visit: ['Enter through the car park at the back.', 'Ten minutes from the airport by taxi.', 'We are on the ground floor, next to the bank.', 'Take the lift to the third floor.', 'The nearest bus stop is right outside.', 'Look for the blue door on the corner.',
    'Free parking is available behind the building.', 'We are a two minute walk from the metro station.', 'The entrance is step-free and there is a lift to every floor.',
    'free parking', 'car park', 'metro station exit', 'bus stops outside', 'wheelchair access', 'side entrance', 'directions to us', 'first floor of the building', 'ramp at the door'],
  policy: ['Missed appointments without notice are charged.', 'Payment is required in full when you book.', 'No outside food or drink, please.', 'Pets must stay on a lead inside.', 'Bookings can be changed up to one day before.', 'Children must be supervised at all times.',
    'Please cancel at least 24 hours before your appointment.', 'Returns are accepted within 14 days with a receipt.',
    'cancellation policy', 'cancel 24 hours ahead', 'refund within 14 days', 'deposit required', 'late arrivals rebook', 'we accept card and cash', 'must be with an adult', 'not refundable', 'exchange with receipt', 'parent must sign'],
  offer: ['Every Wednesday, a free dessert with any main course.', 'Half price haircuts for kids on weekdays.', 'Join this month and pay no joining fee.', 'Get your fifth class free.', 'Ten percent off your first order.', 'Free gift wrapping on all orders.',
    'Happy hour every weekday from 4 to 6 with half price drinks.', 'Ten percent off for students with a valid card.', 'Buy nine coffees and the tenth is free.',
    'discount for students', 'percent off your first', 'special offer this month', 'two for one', 'free delivery on orders', 'happy hour', 'the fourth one free', 'kids eat free'],
  faq: ['Do you take cash? No, cards only.', 'Can I change my booking? Yes, up to a day before.', 'Do I need an appointment? No, walk-ins are welcome.', 'Does the course include a certificate? Yes.', 'Are you open on holidays? Mornings only.', 'Do you deliver? Yes, within the city.',
    'Do you take walk-ins? Yes, but booking is faster.', 'Can I bring my dog? Dogs are welcome on the terrace.', 'Is it suitable for children? Yes, from age five.',
    'do you have? yes', 'can I pay by card? yes', 'is there wifi? yes', 'how long does it take? about', 'are you open on? from'],
};

/** Pages a site can have. `offer` is the business's own list: Menu, Services and prices, Products, Lessons... */
export const PAGE_KINDS = ['home', 'offer', 'pricing', 'about', 'work', 'faq', 'visit'] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

export const PAGE_ANCHORS: Record<PageKind, string[]> = {
  home: ['Patients say our doctors really listen.', 'Regulars say it is the best in town.', 'Why people keep coming back.', 'A friendly place for the whole neighbourhood.',
    'Welcome, here is what we do and why it is good.', 'What customers say about us.', 'people love', 'the best in town', 'a calm place to', 'people come back for', 'caring and friendly', 'short waits'],
  offer: ['New on the menu this week.', 'Hot chocolate, juices and smoothies.', 'Sandwiches and salads made fresh every day.', 'Vaccines, check-ups and blood tests.', 'Treatments for back pain and sports injuries.', 'Eye tests, scans and specialist care.', 'A kids\' menu with smaller portions.', 'Gift boxes and items you can take home.',
    'Our menu with dishes, drinks and prices.', 'The services we offer and what each one costs.', 'Products you can buy, with sizes and prices.',
    'menu', 'drinks', 'food', 'cakes', 'breakfast', 'coffee and tea', 'vegan options', 'services', 'treatment', 'check-ups', 'tests', 'scans', 'checks by our specialist', 'therapy', 'care for',
    'sessions', 'classes', 'lessons', 'products', 'price', 'special offer', 'seasonal', 'made to order'],
  pricing: ['Plans and prices per month or per year.', 'Membership options and what each one includes.', 'plans', 'per month', 'subscription'],
  about: ['We buy our flour and milk from local farms.', 'A small team of people who love what they do.', 'How we work and what we care about.', 'We give back to the neighbourhood.', 'Our history goes back three generations.',
    'Our story, how we started and who we are.', 'Meet the team and the people behind the business.', 'Our values and what we believe in.',
    'our story', 'founded', 'started', 'opened in', 'our team', 'our staff', 'trained', 'our values', 'local farm', 'sustainable', 'we source', 'family business', 'we train every', 'our baristas'],
  work: ['Projects I have worked on and clients I have helped.', 'Case studies and examples of my work.', 'portfolio', 'projects', 'clients'],
  faq: ['Do you send reminders before appointments?', 'Can someone come in with me? Yes, one adult.', 'Payments are due on the day of your visit.', 'Are medical certificates available?', 'What happens if I am late?',
    'Frequently asked questions and answers.', 'Our booking, cancellation and refund rules.', 'What to bring and how to prepare.',
    'do I need', 'can I', 'is it', 'how do I', 'insurance', 'cancellation', 'payment', 'privacy', 'results', 'referral', 'bring your ID', 'late arrivals', 'rebook', 'insurers we accept'],
  visit: ['There is a bike rack and street parking outside.', 'Ring the bell if the door is closed.', 'Ask at reception if you need a wheelchair.', 'The door faces the park, across from the school.', 'Opening times on public holidays may change.',
    'How to find us, parking and directions.', 'Opening hours, address and phone number.', 'Get in touch, send us a message or book a visit.',
    'parking', 'directions', 'metro', 'bus stop', 'taxi', 'entrance', 'ramp', 'lift', 'floor', 'next to', 'opposite', 'call us', 'message us', 'reserve a table'],
};

/** The page each section type belongs on when the page set has it (the rule default for routing). */
export const TEXT_PAGE: Record<TextType, PageKind[]> = {
  steps: ['home', 'offer'], reasons: ['home'], audience: ['about', 'home'], story: ['about', 'home'], team: ['about', 'home'],
  visit: ['visit'], policy: ['faq', 'visit', 'offer'], offer: ['offer', 'home'], faq: ['faq', 'visit'],
};
/** The section type a page gives a piece of text when blink is not sure (the rule default). */
export const PAGE_TEXT: Record<PageKind, TextType> = { home: 'reasons', offer: 'offer', pricing: 'policy', about: 'story', work: 'story', faq: 'policy', visit: 'visit' };

/** Page sets per business type (Sebin, 2026-12-15): café Home, Menu, About, Visit; clinic Home, Services and prices,
 * FAQ, Visit; the others by their recipe. The order is the nav order. */
export const PAGE_SETS: Record<TypeId, PageKind[]> = {
  cafe: ['home', 'offer', 'about', 'visit'], restaurant: ['home', 'offer', 'about', 'visit'], clinic: ['home', 'offer', 'faq', 'visit'],
  salon: ['home', 'offer', 'about', 'visit'], shop: ['home', 'offer', 'faq', 'visit'], gym: ['home', 'offer', 'about', 'visit'],
  tutor: ['home', 'offer', 'about', 'faq', 'visit'], event: ['home', 'offer', 'faq', 'visit'], portfolio: ['home', 'work', 'about', 'visit'],
  saas: ['home', 'pricing', 'faq', 'visit'], agency: ['home', 'offer', 'work', 'about', 'visit'], nonprofit: ['home', 'offer', 'about', 'visit'],
};
/** A page's title and file name. */
export function pageName(k: PageKind, t: TypeId | null): { title: string; slug: string } {
  switch (k) {
    case 'home': return { title: 'Home', slug: 'index' };
    case 'offer': {
      const title = t === 'clinic' ? 'Services and prices' : COPY.itemsNav(t);
      return { title, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'offer' };
    }
    case 'pricing': return { title: 'Pricing', slug: 'pricing' };
    case 'about': return { title: 'About', slug: 'about' };
    case 'work': return { title: 'Work', slug: 'work' };
    case 'faq': return { title: 'FAQ', slug: 'faq' };
    case 'visit': return COPY.visitNav(t) === 'Visit' ? { title: 'Visit', slug: 'visit' } : { title: 'Contact', slug: 'contact' };
  }
}
export const typeOrder = (t: TypeId) => PAGE_SETS[t] ?? (RECIPES[t] ? ['home', 'offer', 'about', 'visit'] : ['home']);

// ---- Matching. Vectors are cosine-normalised by the model, so a dot product is the cosine.
const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
export type Embed = (texts: string[]) => Promise<Float32Array[]> | Float32Array[];

/** Every anchor text, in a fixed order: section types, then pages. */
export const routeAnchors = (more: PageText = {}) => [...Object.values(TEXT_ANCHORS).flat(), ...PAGE_KINDS.flatMap(k => pageAnchors(k, more))];
/** What the site itself already says on each page (item names and notes, the audience line, opening hours, the
 * questions): a page's anchors are the generic ones plus these, so extra text lands next to what it is about. For the
 * business's own offer page the type's own anchor sentences (match.ts) are added too. */
export type PageText = Partial<Record<PageKind, string[]>>;
export const pageAnchors = (k: PageKind, more: PageText) => [...PAGE_ANCHORS[k], ...(more[k] ?? []).map(x => x.slice(0, 200)).filter(Boolean).slice(0, 40)];
export const offerAnchors = (t: TypeId | null) => (t ? TYPE_ANCHORS[t] : []);

/** One piece of the user's text, with each class's best anchor against its best clause (as match.ts rank does). */
export type Scored = { text: Record<TextType, number>; page: Record<PageKind, number> };
export function scoreOne(qs: Float32Array[], anchors: Float32Array[], more: PageText = {}): Scored {
  let i = 0;
  const near = <T extends string>(m: Record<T, string[]>) => Object.fromEntries((Object.entries(m) as [T, string[]][])
    .map(([id, xs]) => [id, r4(Math.max(...xs.map(() => { const a = anchors[i++]!; return Math.max(...qs.map(v => dot(v, a))); })))])) as Record<T, number>;
  return { text: near(TEXT_ANCHORS), page: near(Object.fromEntries(PAGE_KINDS.map(k => [k, pageAnchors(k, more)])) as Record<PageKind, string[]>) };
}

/** Rules that need no model: numbered or step-word lines read as steps, question lines as questions. */
export function ruleType(text: string): TextType | null {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length >= 2 && lines.every(l => /^(?:\d+[.):]\s|step\s*\d|first\b|then\b|next\b|finally\b)/i.test(l))) return 'steps';
  if (lines.length && /\?$/.test(lines[0]!)) return 'faq';
  return null;
}

export type TextPick = { type: TextType; score: number; sure: boolean; by: 'rule' | 'blink' | 'default' };
/** The section type for a piece of text on a given page: a clear rule first, then blink ≥ SURE, else the page's default. */
export function pickType(text: string, s: Scored, page: PageKind): TextPick {
  const rule = ruleType(text);
  if (rule) return { type: rule, score: 1, sure: true, by: 'rule' };
  const [best, score] = (Object.entries(s.text) as [TextType, number][]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]!;
  return score >= SURE ? { type: best, score, sure: true, by: 'blink' } : { type: PAGE_TEXT[page], score, sure: false, by: 'default' };
}

export const PAGE_CAP = 3;
export type Routed = { page: PageKind | null; score: number; type: TextPick };
/** Puts each piece of extra text on a page of the set: highest scores first (greedy), at most `cap` pieces per page,
 * never below SURE. Pieces left over get page null: the tool asks the user. A piece the user already placed keeps
 * its page (`fixed`). The home page takes extras only when it is the best page and sure. */
export function routeExtras(scores: Scored[], texts: string[], set: readonly PageKind[], fixed: (PageKind | null)[] = [], cap = PAGE_CAP): Routed[] {
  const out: (PageKind | null)[] = scores.map((_, i) => (fixed[i] && set.includes(fixed[i]!) ? fixed[i]! : null));
  const used = new Map<PageKind, number>();
  for (const p of out) if (p) used.set(p, (used.get(p) ?? 0) + 1);
  const pairs = scores.flatMap((s, i) => (out[i] ? [] : set.map(p => ({ i, p, v: s.page[p] }))))
    .filter(x => x.v >= SURE).sort((a, b) => b.v - a.v || a.i - b.i || set.indexOf(a.p) - set.indexOf(b.p));
  for (const { i, p } of pairs) {
    if (out[i] || (used.get(p) ?? 0) >= cap) continue;
    out[i] = p; used.set(p, (used.get(p) ?? 0) + 1);
  }
  return scores.map((s, i) => {
    const page = out[i] ?? null;
    return { page, score: page ? s.page[page] : Math.max(...set.map(p => s.page[p])), type: pickType(texts[i]!, s, page ?? 'home') };
  });
}

/** Splits the extras box into pieces: blocks separated by an empty line. A block's first line is its heading when it
 * is short and ends with a colon or has no full stop and more lines follow. */
export function extraBlocks(text: string): { head: string; lines: string[]; raw: string }[] {
  return text.slice(0, 8000).replace(/\r\n?/g, '\n').split(/\n\s*\n/).map(b => b.split('\n').map(l => l.trim()).filter(Boolean)).filter(b => b.length)
    .slice(0, 12).map(b => {
      const first = b[0]!, headish = b.length > 1 && first.length <= 60 && (/:$/.test(first) || !/[.!?]$/.test(first));
      const lines = (headish ? b.slice(1) : b).map(l => l.replace(/^[-•*]\s+/, '').slice(0, 400));
      return { head: headish ? first.replace(/:$/, '').slice(0, 60) : '', lines, raw: b.join('\n') };
    });
}

/** Embeds the anchors and each piece (whole text and its clauses), and scores them. */
/** What is compared with the anchors: the whole text, its clauses, and every run of four words, so that a short
 * anchor ("free delivery") meets the words it names inside a long sentence. At most 40 pieces. */
export function pieces(text: string): string[] {
  const ws = text.slice(0, 1200).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
  const win: string[] = [];
  for (let i = 0; i + 4 <= ws.length; i++) win.push(ws.slice(i, i + 4).join(' '));
  return [...new Set([...clauses(text), ...win])].slice(0, 40);
}
export async function scoreTexts(texts: string[], embed: Embed, more: PageText = {}): Promise<Scored[]> {
  const a = routeAnchors(more), cs = texts.map(t => pieces(t));
  const v = await embed([...a, ...cs.flat()]);
  const av = v.slice(0, a.length);
  let k = a.length;
  return cs.map(c => { const qs = v.slice(k, k + c.length); k += c.length; return scoreOne(qs, av, more); });
}

/** The site's own words per page, for pageAnchors: what is already on each page of the set. */
export function siteText(c: Content): PageText {
  const visit = [c.address, c.area && `in ${c.area}`, ...c.hours.map(([d, t]) => `Open ${d} ${t}`), c.phone ? 'Call us' : '', c.email ? 'Email us' : ''].filter(Boolean);
  return {
    home: [...c.feats.map(f => `${f[0]}. ${f[1]}`), ...c.quotes.map(q => q[0])],
    offer: [...offerAnchors(c.type), ...c.items.map(x => [x.name, x.note].filter(Boolean).join(', '))],
    pricing: c.plans.map(pl => `${pl[0]} plan, ${pl[2]}`),
    about: [c.audience, ...c.stats.map(s => s[1])].filter(Boolean),
    faq: c.faqs.map(q => `${q[0]} ${q[1]}`),
    visit,
  };
}
