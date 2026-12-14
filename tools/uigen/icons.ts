// Icons for feature cards (Sebin, 2026-12-14, group 10). A card shows an icon only when one fits what the card says:
// first a keyword map (the business type's own words, then the general list) over the card's title and text; if no
// keyword fits, blink-8M's nearest icon anchor, used only at 0.35 cosine or more (the same bar as the brief match).
// No match, no tile: the card closes up. A section shows icons only when every card in it has one (a row where some
// cards have a tile and some don't reads as broken), and no icon repeats within it. Icons are Lucide (ISC), copied as
// SVG elements into icon-data.ts by scripts/icons/build-icons.mjs; the exported page stays script-free.
import { ICON_NODES } from './icon-data';
import type { TypeId } from './types';

/** Each icon and the words that call for it (lower case; a phrase may hold spaces or a hyphen). */
export const ICONS: Record<string, string[]> = {
  'clock': ['time', 'same-day', 'same day', 'today', 'hour', 'hours', 'quick', 'minutes', 'open', 'early', 'late', '24/7', 'wait', 'waiting', 'opening'],
  'calendar-check': ['booking', 'bookings', 'appointment', 'appointments', 'schedule', 'reserve', 'reservation', 'reservations', 'calendar', 'weekly', 'every week'],
  'phone': ['call', 'phone', 'ring', 'hotline', 'telephone'],
  'house': ['home', 'house', 'doorstep', 'at home', 'housing'],
  'truck': ['delivery', 'deliver', 'delivered', 'shipping', 'ship', 'courier', 'dispatch'],
  'map-pin': ['location', 'nearby', 'address', 'neighbourhood', 'neighborhood', 'local', 'find us', 'branches'],
  'car': ['parking', 'park', 'drive', 'car', 'cars', 'drive-through'],
  'flask-conical': ['lab', 'labs', 'laboratory', 'test', 'tests', 'testing', 'samples', 'blood'],
  'baby': ['child', 'children', 'kids', 'kid', 'baby', 'babies', 'infant', 'infants', 'toddler', 'toddlers', 'paediatric', 'pediatric'],
  'users': ['family', 'families', 'team', 'group', 'groups', 'community', 'everyone', 'people', 'together', 'members', 'membership', 'classes'],
  'syringe': ['vaccine', 'vaccines', 'vaccination', 'vaccinations', 'jab', 'jabs', 'injection', 'injections'],
  'stethoscope': ['doctor', 'doctors', 'gp', 'check-up', 'check-ups', 'checkup', 'checkups', 'physician', 'medical', 'clinic', 'nurse', 'nurses'],
  'heart-pulse': ['health', 'healthy', 'heart', 'wellbeing', 'well-being', 'wellness', 'cardio', 'physio', 'physiotherapy'],
  'hand-heart': ['care', 'caring', 'kind', 'kindness', 'support', 'older', 'elderly', 'volunteer', 'volunteers', 'help'],
  'pill': ['medicine', 'medicines', 'prescription', 'prescriptions', 'pharmacy', 'pills', 'repeat'],
  'toothbrush': ['dental', 'dentist', 'teeth', 'tooth', 'braces', 'hygienist'],
  'face-slightly-smiling': ['smile', 'smiles', 'friendly', 'welcoming', 'happy'],
  'eye': ['eye', 'eyes', 'vision', 'sight', 'glasses', 'optician'],
  'shield-check': ['safe', 'safety', 'secure', 'security', 'privacy', 'private', 'insured', 'insurance', 'guarantee', 'guaranteed', 'warranty', 'trusted', 'trust'],
  'coffee': ['coffee', 'espresso', 'latte', 'lattes', 'cappuccino', 'cafe', 'café', 'flat white', 'brew', 'cold brew', 'tea'],
  'bean': ['bean', 'beans', 'roast', 'roasted', 'roasting', 'roaster', 'roasters', 'single origin'],
  'croissant': ['pastry', 'pastries', 'croissant', 'croissants', 'breakfast', 'brunch'],
  'wheat': ['bread', 'sourdough', 'bun', 'buns', 'flour', 'grain', 'loaf', 'loaves', 'oven', 'bakery', 'baked', 'bake', 'bakes'],
  'cake-slice': ['cake', 'cakes', 'dessert', 'desserts', 'sweet', 'sweets'],
  'leaf': ['organic', 'natural', 'plant', 'plants', 'plant-based', 'vegan', 'vegetarian', 'green', 'eco', 'sustainable', 'fresh', 'seasonal'],
  'utensils': ['food', 'dish', 'dishes', 'menu', 'lunch', 'dinner', 'meal', 'meals', 'eat', 'dine', 'dining', 'dine-in', 'takeaway'],
  'chef-hat': ['chef', 'chefs', 'cook', 'cooking', 'cooked', 'recipe', 'recipes', 'homemade', 'kitchen'],
  'wine': ['wine', 'wines', 'drinks', 'bar', 'cocktail', 'cocktails'],
  'volume-x': ['quiet', 'silent', 'silence', 'no music', 'peaceful'],
  'sunrise': ['morning', 'mornings', 'sunrise', 'dawn'],
  'moon': ['night', 'nights', 'evening', 'evenings', 'late-night'],
  'wifi': ['wifi', 'wi-fi', 'internet'],
  'laptop': ['laptop', 'laptops', 'work-friendly', 'sockets', 'coworking', 'co-working', 'remote', 'coding', 'code', 'developer', 'developers', 'website', 'websites', 'web'],
  'scissors': ['cut', 'cuts', 'haircut', 'haircuts', 'trim', 'trims', 'barber', 'hair', 'fade', 'fades'],
  'sparkles': ['beauty', 'facial', 'facials', 'glow', 'clean', 'cleaning', 'polish', 'shine', 'nails', 'lashes', 'brows', 'makeup'],
  'palette': ['characters', 'illustrations', 'colour', 'color', 'colours', 'design', 'designs', 'brand', 'branding', 'art', 'creative', 'paint', 'painting', 'illustration'],
  'dumbbell': ['weights', 'gym', 'strength', 'lifting', 'training', 'workout', 'workouts', 'equipment'],
  'activity': ['fitness', 'run', 'running', 'spin', 'hiit', 'yoga', 'pilates', 'progress', 'track'],
  'graduation-cap': ['exam', 'exams', 'study', 'students', 'student', 'course', 'courses', 'learn', 'learning', 'lesson', 'lessons', 'school', 'degree', 'tutoring', 'teacher', 'teachers'],
  'book-open': ['reading', 'read', 'books', 'library', 'homework', 'story', 'stories', 'guide', 'guides'],
  'eighth-notes': ['music', 'band', 'bands', 'live music', 'concert', 'concerts', 'song', 'songs', 'piano', 'guitar', 'dj'],
  'ticket': ['ticket', 'tickets', 'entry', 'admission', 'pass', 'passes'],
  'mic': ['speakers', 'speaker', 'talk', 'talks', 'podcast', 'keynote', 'panel', 'panels'],
  'camera': ['photo', 'photos', 'photography', 'photographer', 'portrait', 'portraits', 'wedding', 'weddings', 'shoot'],
  'image': ['gallery', 'prints', 'pictures', 'exhibition', 'exhibitions'],
  'briefcase': ['business', 'businesses', 'clients', 'client', 'consulting', 'consultancy', 'strategy', 'professional', 'company', 'companies'],
  'trending-up': ['growth', 'grow', 'sales', 'revenue', 'seo', 'ads', 'marketing', 'conversion', 'conversions', 'leads'],
  'chart-column': ['reports', 'report', 'reporting', 'analytics', 'dashboard', 'dashboards', 'data', 'insights', 'metrics'],
  'zap': ['fast', 'speed', 'instant', 'instantly', 'automate', 'automation', 'automatic', 'automatically', 'quickly'],
  'lock': ['encrypted', 'encryption', 'password', 'passwords', 'locked'],
  'cloud': ['cloud', 'sync', 'backup', 'backups'],
  'plug': ['integrations', 'integration', 'integrate', 'api', 'connect', 'connects', 'plugins'],
  'bot': ['ai', 'assistant', 'chatbot'],
  'gift': ['gift', 'gifts', 'present', 'presents', 'voucher', 'vouchers', 'gift card'],
  'shopping-bag': ['shop', 'store', 'buy', 'products', 'product', 'order', 'orders', 'stalls', 'market', 'makers'],
  'package': ['packaging', 'parcel', 'parcels', 'returns', 'return', 'box', 'boxes'],
  'tag': ['price', 'prices', 'sale', 'discount', 'discounts', 'deal', 'deals', 'offer', 'offers', 'affordable', 'cheap', 'budget'],
  'gem': ['jewellery', 'jewelry', 'luxury', 'premium', 'rings', 'necklaces'],
  'hammer': ['handmade', 'craft', 'crafted', 'repair', 'repairs', 'build', 'building', 'fix', 'fixes', 'tools'],
  'paw-print': ['pet', 'pets', 'dog', 'dogs', 'cat', 'cats', 'animal', 'animals', 'vet', 'vets', 'shelter', 'adopt', 'adoption'],
  'heart-handshake': ['donate', 'donation', 'donations', 'fundraising', 'charity', 'cause', 'give', 'giving'],
  'languages': ['languages', 'language', 'translation', 'bilingual', 'english', 'arabic', 'hindi'],
  'globe': ['international', 'worldwide', 'global', 'world', 'countries'],
  'message-circle': ['chat', 'comments', 'comment', 'replies', 'questions', 'advice', 'consultation', 'consultations', 'answers', 'feedback'],
  'star': ['rated', 'rating', 'ratings', 'reviews', 'favourite', 'favorite', 'quality', 'award-winning'],
  'award': ['certified', 'accredited', 'qualified', 'licensed', 'experienced', 'experts', 'expert', 'specialist', 'specialists', 'years'],
  'person-wheelchair': ['accessible', 'accessibility', 'wheelchair', 'step-free', 'ramp'],
  'armchair': ['seating', 'seats', 'seat', 'comfortable', 'cosy', 'cozy', 'lounge', 'sofa'],
  'sun': ['outdoor', 'outdoors', 'terrace', 'garden', 'patio', 'summer', 'sunny'],
  'recycle': ['recycle', 'recycled', 'recycling', 'reusable', 'refill', 'refills', 'zero-waste'],
  'person-cycling': ['bike', 'bikes', 'cycling', 'cycle'],
  'flower-2': ['spa', 'massage', 'massages', 'relax', 'relaxing', 'relaxation', 'flowers', 'florist'],
  'credit-card': ['pay', 'payment', 'payments', 'card', 'cards', 'billing', 'invoice', 'invoices', 'checkout'],
  'file-text': ['documents', 'document', 'forms', 'paperwork', 'notes', 'contract', 'contracts', 'results', 'records'],
  'headphones': ['helpdesk', 'help desk', 'listen', 'audio'],
  'video': ['video', 'videos', 'virtual', 'telehealth', 'online consult', 'streaming', 'zoom'],
  'circle-check': ['simple', 'easy', 'checklist', 'ready', 'done', 'approved'],
  'refresh-ccw': ['cancel anytime', 'flexible', 'renew', 'swap', 'exchange'],
  'flame': ['wood-fired', 'fire', 'fired', 'grill', 'grills', 'grilled', 'spicy', 'bbq', 'barbecue', 'charcoal'],
  'notebook': ['notebook', 'notebooks', 'stationery', 'journal', 'journals', 'paper', 'planner', 'planners'],
  'pen-line': ['pen', 'pens', 'writing', 'write', 'ink', 'sign', 'signing'],
  'user': ['one-to-one', 'one-on-one', '1:1', 'personal', 'individual', 'private lessons', 'personal trainer'],
  'map': ['maps', 'map', 'route', 'routes', 'tour', 'tours', 'directions'],
  'workflow': ['process', 'workflow', 'workflows', 'steps', 'pipeline'],
  'kanban': ['board', 'boards', 'kanban', 'tasks', 'task', 'projects', 'project'],
  'bell': ['reminders', 'reminder', 'alerts', 'alert', 'notifications', 'notification'],
  'smartphone': ['mobile', 'app', 'apps', 'ios', 'android', 'phone app'],
  'target': ['programme', 'programmes', 'program', 'programs', 'goals', 'goal', 'focus', 'focused', 'personal plan', 'targets'],
};

/** A business type's own words, checked before the general list: the same word means a different thing per type. */
export const TYPE_WORDS: Partial<Record<TypeId, Record<string, string>>> = {
  clinic: { visits: 'stethoscope', visit: 'stethoscope', results: 'file-text', care: 'hand-heart', walk: 'clock', online: 'calendar-check' },
  cafe: { beans: 'bean', mornings: 'sunrise', seating: 'armchair', laptops: 'wifi', oat: 'leaf', milk: 'coffee' },
  restaurant: { tables: 'utensils', table: 'utensils', private: 'users', grill: 'chef-hat', delivery: 'truck' },
  salon: { colour: 'palette', color: 'palette', styling: 'scissors', products: 'sparkles', treatments: 'sparkles', treatment: 'sparkles' },
  gym: { classes: 'users', coaches: 'award', coaching: 'award', open: 'clock', plans: 'target' },
  tutor: { classes: 'graduation-cap', online: 'video', progress: 'chart-column', small: 'users' },
  event: { stalls: 'shopping-bag', food: 'utensils', stage: 'music', workshops: 'hammer' },
  shop: { returns: 'package', shipping: 'truck', handmade: 'hammer' },
  saas: { teams: 'users', plans: 'tag', templates: 'file-text', support: 'message-circle' },
  agency: { campaigns: 'trending-up', websites: 'laptop', social: 'message-circle', workshops: 'users' },
  nonprofit: { volunteers: 'hand-heart', families: 'users', food: 'utensils' },
  portfolio: { commissions: 'palette', projects: 'briefcase', cv: 'file-text', book: 'book-open' },
};

/** The sentence blink compares a card with, per icon: its name and words. */
export const iconAnchors = (): [string, string][] => Object.entries(ICONS).map(([n, w]) => [n, `${n.replace(/-/g, ' ')}: ${w.slice(0, 12).join(', ')}`]);

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}/'-]+/gu, ' ').trim()} `;
const has = (t: string, w: string) => t.includes(` ${w} `) || (!w.includes(' ') && (t.includes(` ${w}s `) || t.includes(` ${w}es `)));

/** Icons that fit a card, best first, with their keyword scores (a title word counts 3, a word in the text 1). */
export function keywordIcons(title: string, text: string, type: TypeId | null): { name: string; score: number }[] {
  const tt = norm(title), dt = norm(text), score = new Map<string, number>(), seen = new Map<string, Set<string>>();
  const add = (name: string, w: string, own: boolean) => {
    // "visit" and "visits" are one word: each word counts once per icon.
    const stem = w.replace(/(?:es|s)$/, ''), got = seen.get(name) ?? new Set<string>();
    if (got.has(stem)) return;
    const ti = tt.indexOf(` ${w} `);
    const s = (has(tt, w) ? 3 + (ti >= 0 ? 0.6 * (1 - ti / tt.length) : 0) : 0) + (has(dt, w) ? 1 : 0) + (own ? 0.05 : 0);
    if (s <= 0.05) return;
    got.add(stem); seen.set(name, got);
    score.set(name, Math.max(score.get(name) ?? 0, s) + (score.has(name) ? 0.5 : 0));
  };
  // The type's own words first (a tie goes to them), so "visits" at a clinic means a doctor; an earlier title word
  // wins over a later one.
  for (const [w, name] of Object.entries((type && TYPE_WORDS[type]) || {})) add(name, w, true);
  for (const [name, ws] of Object.entries(ICONS)) for (const w of ws) add(name, w, false);
  return [...score].map(([name, s]) => ({ name, score: Math.round(s * 100) / 100 })).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

/** Least keyword score that counts as a match: a word in the title, or two in the text. */
export const KEYWORD_MIN = 2;
/** Least cosine for blink's nearest icon (match.ts uses the same bar for the brief). */
export const BLINK_MIN = 0.35;
/** The key a card's blink hint is stored under. */
export const hintKey = (f: readonly [string, string]) => `${f[0]}\n${f[1]}`;

/** One icon per card, all different, or null when any card has none (the section then shows no tiles). `hints`
 * are blink's picks for cards no keyword fits (iconHints), computed ahead because page building is synchronous. */
export function pickIcons(feats: readonly (readonly [string, string])[], type: TypeId | null, hints?: Readonly<Record<string, string | null>>): string[] | null {
  if (!feats.length) return null;
  const used = new Set<string>(), out: string[] = [];
  for (const f of feats) {
    const cands = keywordIcons(f[0], f[1], type).filter(x => x.score >= KEYWORD_MIN).map(x => x.name);
    const hint = hints?.[hintKey(f)];
    const pick = cands.find(n => !used.has(n)) ?? (!cands.length && hint && ICON_NODES[hint] && !used.has(hint) ? hint : undefined);
    if (!pick) return null;
    used.add(pick); out.push(pick);
  }
  return out;
}

const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };
/** blink-8M's nearest icon for each card that no keyword fits, or null below BLINK_MIN. `embed` is the static-embed
 * engine (unit vectors). Cards a keyword fits are not embedded. */
export async function iconHints(feats: readonly (readonly [string, string])[], type: TypeId | null, embed: (texts: string[]) => Promise<Float32Array[]> | Float32Array[]): Promise<Record<string, string | null>> {
  const need = feats.filter(f => !keywordIcons(f[0], f[1], type).some(x => x.score >= KEYWORD_MIN));
  if (!need.length) return {};
  const anchors = iconAnchors();
  const v = await embed([...anchors.map(a => a[1]), ...need.map(f => `${f[0]}. ${f[1]}`)]);
  const out: Record<string, string | null> = {};
  need.forEach((f, i) => {
    const q = v[anchors.length + i]!;
    let best = -1, name: string | null = null;
    anchors.forEach(([n], j) => { const s = dot(q, v[j]!); if (s > best) { best = s; name = n; } });
    out[hintKey(f)] = best >= BLINK_MIN ? name : null;
  });
  return out;
}
