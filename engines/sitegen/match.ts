// Free-text brief → business type and family, with blink-8M (Sebin, 2026-12-13, group 3). Each type and each family
// has a few anchor sentences written for Localkit; the brief's vector is compared with every anchor by cosine, and
// the class of the nearest anchor wins. Below 0.35 the tool asks the user to pick instead of guessing.
// Blink is used only for this matching: it never scores, ranks or compares layouts (patent watch, handoff §21).
import { RECIPES, type FamilyKey } from './recipes';
import type { TypeId } from './types';

export const SURE = 0.35;

export const TYPE_ANCHORS: Record<TypeId, string[]> = {
  cafe: ['A cosy café serving coffee, tea and pastries.', 'Coffee shop with espresso, cold brew and fresh bakes.', 'A neighbourhood coffee spot with breakfast and cake.',
    'Specialty coffee roasters with a small café and seating.', 'Bakery café with croissants, sandwiches and lattes.'],
  restaurant: ['A restaurant serving lunch and dinner.', 'Family-run kitchen with a seasonal menu and table bookings.', 'Fine dining restaurant with a chef tasting menu.',
    'Grill and bistro serving burgers, steaks and seafood.', 'Indian, Lebanese and Italian dishes for dine-in, takeaway and delivery.'],
  clinic: ['A medical clinic with doctors and nurses.', 'Family doctor practice with appointments and vaccinations.', 'Dental clinic for check-ups, cleaning and braces.',
    'Physiotherapy and health clinic treating patients.', 'Vet, eye or skin clinic with check-ups and treatment.'],
  salon: ['A hair salon for cuts, colour and styling.', 'Beauty salon offering nails, lashes, brows and facials.', 'Barber shop for haircuts, fades and beard trims.',
    'Spa with massages, skin care and treatments.', 'Hairdresser and stylist for blow-dry and balayage.'],
  shop: ['An online shop selling products with delivery.', 'A small store selling clothes, gifts and home goods.', 'Boutique selling handmade jewellery and accessories.',
    'Buy notebooks, stationery and books from our shop.', 'Ecommerce store with free shipping and returns.'],
  gym: ['A gym with weights, classes and personal training.', 'Fitness studio for yoga, pilates and spin classes.', 'CrossFit and strength training box with coaches.',
    'Martial arts and boxing club with memberships.', 'Workout space open early with trainers and equipment.'],
  tutor: ['A tutor teaching maths and science to students.', 'Online course teaching coding step by step.', 'Language school with English and Arabic lessons.',
    'Exam preparation classes and homework help for kids.', 'Music teacher giving piano and guitar lessons.'],
  event: ['An event with tickets, music and food.', 'A conference with speakers, talks and workshops.', 'Festival weekend with live bands and stalls.',
    'A meetup, workshop, gala or party; talks every month, book a seat.', 'Night market every Friday with makers and street food.'],
  portfolio: ['A personal portfolio showing my work.', 'Freelance designer and illustrator available for commissions.', 'Photographer portfolio with weddings and portraits.',
    'I am a developer; here are my projects and CV.', 'Artist showing paintings, prints and exhibitions.'],
  saas: ['Software app for teams with a free trial and plans.', 'A SaaS platform to automate invoices and reports.', 'Cloud tool, CRM or API for developers, with a dashboard and monthly pricing.',
    'Sign up for our app to manage tasks and projects.', 'AI software that helps businesses save time.'],
  agency: ['A creative agency for branding and websites.', 'Marketing agency running ads, social media and SEO.', 'Design studio working with clients on campaigns.',
    'Consultancy helping companies with strategy and growth.', 'Web development agency building apps for startups.'],
  nonprofit: ['A charity helping people in need.', 'Nonprofit organisation running programmes with volunteers and donations.', 'Food bank collecting and sharing food with families.',
    'Community group raising money for a cause.', 'Animal shelter rescuing pets; donate or adopt.'],
};

export const FAMILY_ANCHORS: Record<FamilyKey, string[]> = {
  minimal: ['Clean, simple and minimal, lots of white space.', 'Calm, quiet and uncluttered, nothing extra.', 'Modern and minimalist, professional and clear.'],
  swiss: ['A strict grid with precise typography, modernist and orderly.', 'Swiss style: structured, rational, black and white with one accent.', 'Sharp, technical and systematic design.'],
  editorial: ['Like a magazine, with stories and long reading.', 'Editorial and literary, serif headlines and essays.', 'A journal feel with columns and thoughtful writing.'],
  bold: ['Bold, loud and energetic with huge type.', 'Strong, confident and high contrast, makes a statement.', 'Powerful and intense, big colour blocks.', 'Loud colours and massive headlines.'],
  playful: ['Fun, colourful and playful, for kids and families.', 'Cheerful and bright with friendly shapes.', 'Whimsical and happy, cute and lively.'],
  boutique: ['Warm, cosy and inviting, a small neighbourhood place.', 'Handcrafted boutique with a personal, homely touch.', 'Intimate and welcoming, soft warm colours.'],
  utility: ['Practical and no-nonsense, the key facts up front.', 'A local service: quick, reliable and no fuss.', 'Useful and direct, easy to call or find.'],
  'elegant-dark': ['Elegant and luxurious, dark and refined.', 'Premium, upscale and sophisticated, black and gold.', 'Exclusive night-time mood, moody and classy.'],
  organic: ['Natural, organic and eco-friendly, plants and earth tones.', 'Sustainable, green and gentle, made from natural materials.', 'Soft, flowing and wholesome, close to nature.'],
  retro: ['Retro and vintage, a nostalgic old-school look.', 'Seventies and eighties style, throwback and classic diner.', 'Old-fashioned charm, analogue and nostalgic.'],
};

export type Ranked<T> = { id: T; score: number }[];
export type Match = { type: Ranked<TypeId>; family: Ranked<FamilyKey>; typeSure: boolean; familySure: boolean };

const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };
const round = (x: number) => Math.round(x * 1e4) / 1e4;

/** The anchor texts in a fixed order, so their vectors can be embedded once and reused. */
export const anchorTexts = () => [...Object.values(TYPE_ANCHORS).flat(), ...Object.values(FAMILY_ANCHORS).flat()];

/** Ranks classes by their nearest anchor. `vecs` are the anchor vectors (anchorTexts order); `qs` are the
 * brief's vectors: the whole text and each clause. A class scores its best anchor against its best clause, so
 * "dentist, moody dark luxury" scores clinic on "dentist" and Elegant-dark on "moody dark luxury" instead of
 * averaging the two into a vector that is near neither. */
export function rank(qs: Float32Array | Float32Array[], vecs: Float32Array[]): Match {
  const q = Array.isArray(qs) ? qs : [qs];
  let i = 0;
  const near = <T extends string>(m: Record<T, string[]>): Ranked<T> => (Object.entries(m) as [T, string[]][])
    .map(([id, xs]) => ({ id, score: round(Math.max(...xs.map(() => { const a = vecs[i++]!; return Math.max(...q.map(v => dot(v, a))); }))) }))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  const type = near(TYPE_ANCHORS), family = near(FAMILY_ANCHORS);
  return { type, family, typeSure: type[0]!.score >= SURE, familySure: family[0]!.score >= SURE };
}

/** The whole brief, then its clauses (split at punctuation and line breaks), at most 12, each with a letter in it. */
export function clauses(text: string): string[] {
  const t = text.slice(0, 4000).trim();
  const parts = t.split(/[,.;:!?\n\u060C\u061B\u3001\u3002|/]+/).map(x => x.trim()).filter(x => /\p{L}/u.test(x));
  return [...new Set([t, ...parts])].slice(0, 13);
}

/** Business-type words in Arabic, Hindi and Urdu (Devanagari and Latin), French and Spanish, for briefs that mix
 * languages: blink-8M's vocabulary is mostly English, so "عيادة" or "dukaan" reach it as noise. A whole-word hit lifts
 * that type to at least WORD_SCORE. This is a rule, like the recipes; it doesn't involve a model. Words that mean
 * different things in different businesses (club, classes, market, coaching, boutique) are left out. */
export const TYPE_WORDS: Record<TypeId, string[]> = {
  cafe: ['مقهى', 'كافيه', 'كافي', 'قهوة', 'كوفي', 'café', 'cafetería', 'cafeteria', 'boulangerie', 'panadería', 'kahwa', 'qahwa', 'कैफ़े', 'कैफे', 'चाय'],
  restaurant: ['مطعم', 'مطاعم', 'مشاوي', 'مأكولات', 'restaurante', 'brasserie', 'bistrot', 'taquería', 'dhaba', 'khana', 'ढाबा', 'रेस्टोरेंट', 'रेस्तरां'],
  clinic: ['عيادة', 'عيادات', 'طبيب', 'دكتور', 'مستشفى', 'أسنان', 'اسنان', 'clinique', 'médecin', 'dentiste', 'clínica', 'médico', 'dentista', 'dawakhana', 'davakhana', 'hakim', 'क्लिनिक', 'डॉक्टर', 'दवाखाना'],
  salon: ['صالون', 'حلاق', 'تجميل', 'coiffure', 'coiffeur', 'peluquería', 'barbería', 'estética', 'नाई', 'सैलून', 'parlour'],
  shop: ['متجر', 'محل', 'dukaan', 'dukan', 'दुकान', 'tienda', 'magasin'],
  gym: ['رياضي', 'رياضة', 'جيم', 'gimnasio', 'gymnase', 'जिम', 'vyayamshala'],
  tutor: ['دروس', 'مدرس', 'معلم', 'تعليم', 'مدرسة', 'profesor', 'tutoría', 'enseignant', 'ट्यूशन', 'कोचिंग', 'padhai', 'shiksha'],
  event: ['مهرجان', 'حفل', 'حفلة', 'مؤتمر', 'فعالية', 'fiesta', 'concierto', 'conférence', 'conferencia', 'mela', 'मेला'],
  portfolio: ['مصور', 'رسام', 'portafolio', 'photographe', 'fotógrafo', 'ilustrador', 'illustrateur'],
  saas: ['تطبيق', 'برنامج', 'منصة', 'aplicación', 'logiciel', 'plataforma', 'सॉफ्टवेयर', 'ऐप'],
  agency: ['وكالة', 'تسويق', 'agence', 'agencia'],
  nonprofit: ['جمعية', 'خيرية', 'تبرع', 'تبرعات', 'صدقة', 'fundación', 'benéfica', 'caritativa', 'bénévoles', 'donaciones', 'donativos', 'दान'],
};
export const WORD_SCORE = 0.6;
const AR = /[\u0600-\u06FF]/;
const norm = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '');
const WORD_TYPE = new Map<string, TypeId>((Object.entries(TYPE_WORDS) as [TypeId, string[]][]).flatMap(([t, ws]) => ws.map(w => [norm(w), t] as [string, TypeId])));
/** The types whose words appear whole in the text. Arabic words may carry و, ال, بال, لل or ل in front. */
export function typeWords(text: string): Set<TypeId> {
  const hit = new Set<TypeId>();
  for (const w of norm(text).match(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*/gu) ?? []) {
    const forms = [w];
    if (AR.test(w)) { const v = w.replace(/^و(?=..)/, ''); forms.push(v, v.replace(/^(?:بال|لل|ال|ل)(?=..)/, '')); }
    for (const f of forms) { const t = WORD_TYPE.get(f); if (t) hit.add(t); }
  }
  return hit;
}
/** Lifts the types named by a word in the brief; the blink score keeps them in order among themselves. */
export function withWords(m: Match, text: string): Match {
  const hit = typeWords(text);
  if (!hit.size) return m;
  const type = m.type.map(x => (hit.has(x.id) ? { id: x.id, score: round(Math.max(x.score, WORD_SCORE + x.score / 10)) } : x))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  return { ...m, type, typeSure: type[0]!.score >= SURE };
}

/** A decade ("70s", "1980s", "90's") is a look blink can't read from digits: it lifts Retro like a type word. */
const DECADE = /(?:^|[^\p{L}\p{N}])(?:19)?[5-9]0['’]?s(?![\p{L}\p{N}])/u;
export function withDecade(m: Match, text: string): Match {
  if (!DECADE.test(text.toLowerCase())) return m;
  const family = m.family.map(x => (x.id === 'retro' ? { id: x.id, score: round(Math.max(x.score, WORD_SCORE + x.score / 10)) } : x))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  return { ...m, family, familySure: family[0]!.score >= SURE };
}

/** Embeds the anchors and the brief in one call, then ranks. `embed` is the static-embed engine (blink-8M). */
export async function matchBrief(text: string, embed: (texts: string[]) => Promise<Float32Array[]> | Float32Array[]): Promise<Match> {
  const a = anchorTexts(), cs = clauses(text);
  const v = await embed([...a, ...cs]);
  return withDecade(withWords(rank(v.slice(a.length), v.slice(0, a.length)), text), text);
}

/** The two families the form would suggest: blink's two nearest when it is sure of the style, otherwise the
 * recipe's first two for the nearest type (what "Match the business" draws). */
export function familyGuess(m: Match): FamilyKey[] {
  return m.familySure ? m.family.slice(0, 2).map(f => f.id) : RECIPES[m.type[0]!.id].fams.slice(0, 2);
}
