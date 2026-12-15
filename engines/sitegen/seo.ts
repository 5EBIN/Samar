// Website maker search details (Sebin, 2026-12-15, group 11 part 6G). Everything here is taken from what the user
// typed: page titles and descriptions are the user's own sentences, cut at a word; the schema.org data lists only
// facts the user entered. Never a rating, a review or a made-up fact.
import type { Content } from './gen';
import type { TypeId } from './types';

export const TITLE_MAX = 60;
export const DESC_MAX = 155;
/** Cuts at a word boundary, with an ellipsis when cut. */
export function cut(s: string, n: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const w = t.slice(0, n - 1).replace(/\s+\S*$/, '').replace(/[\s,;:–—-]+$/, '');
  return (w || t.slice(0, n - 1)) + '…';
}
/** The user's sentences, in order. */
export const sentences = (s: string) => (s.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]*/g) ?? []).map(x => x.trim()).filter(x => x.length >= 3);
/** A page's title: the home page is the name and the tagline; other pages the page name and the business name. */
export function pageTitle(c: Content, page: string | null): string {
  if (!page) return cut(c.tag && c.tag !== c.name ? `${c.name} – ${c.tag}` : c.name, TITLE_MAX);
  const t = `${page} – ${c.name}`;
  return t.length <= TITLE_MAX ? t : cut(page, TITLE_MAX);
}
/** A page's description: the first of its own sentences that reads as one (40 to 155 characters), else the first
 * sentences joined and cut, else the home page's. `own` lists the page's texts in the order they show. */
export function pageDescription(c: Content, own: string[]): string {
  const all = own.flatMap(sentences);
  const fit = all.find(s => s.length >= 40 && s.length <= DESC_MAX);
  if (fit) return fit;
  if (all.length) { const j = cut(all.join(' '), DESC_MAX); if (j.length >= 40) return j; }
  return cut(c.sub || c.tag || c.name, DESC_MAX);
}

/** schema.org type by business type. */
const LD_TYPE: Partial<Record<TypeId, string>> = { cafe: 'CafeOrCoffeeShop', restaurant: 'Restaurant', clinic: 'MedicalClinic', salon: 'BeautySalon', shop: 'Store', gym: 'ExerciseGym' };
const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] as const;
const DAY = (s: string) => { const k = s.toLowerCase().slice(0, 2); return (DAYS as readonly string[]).includes(k) ? k : null; };
/** "Sat–Thu", "Mon to Fri", "Every day", "Weekdays" → schema.org day codes ("Sa-Th"); null when unsure. */
export function ldDays(s: string): string | null {
  const t = s.trim().toLowerCase();
  if (/^(?:every ?day|daily|all week|7 days(?: a week)?)$/.test(t)) return 'Mo-Su';
  if (t === 'weekdays') return 'Mo-Fr';
  if (t === 'weekends') return 'Sa,Su';
  const parts = t.split(/\s*(?:,|&|\band\b)\s*/);
  const out: string[] = [];
  for (const p of parts) {
    const m = /^([a-z]{2,9})\.?(?:\s*(?:[–—-]|to|through)\s*([a-z]{2,9})\.?)?$/.exec(p);
    if (!m) return null;
    const a = DAY(m[1]!), b = m[2] ? DAY(m[2]) : null;
    if (!a || (m[2] && !b)) return null;
    const cap = (d: string) => d[0]!.toUpperCase() + d[1];
    out.push(b ? `${cap(a)}-${cap(b)}` : cap(a));
  }
  return out.length ? out.join(',') : null;
}
/** "8 am – 9 pm", "08:00–21:00", "7am-7pm", "12 pm – 11 pm" → "08:00-21:00"; null when unsure. */
export function ldTimes(s: string): string | null {
  const one = (x: string): string | null => {
    const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/i.exec(x.trim());
    if (!m) return null;
    let hh = Number(m[1]); const mm = m[2] ?? '00', ap = m[3]?.toLowerCase().replace(/\./g, '');
    if (ap) { if (hh < 1 || hh > 12) return null; hh = (hh % 12) + (ap === 'pm' ? 12 : 0); } else if (!m[2] || hh > 24) return null;
    return `${String(hh).padStart(2, '0')}:${mm}`;
  };
  const m = /^(.+?)\s*(?:[–—-]|to)\s*(.+)$/i.exec(s.trim());
  if (!m) return null;
  const a = one(m[1]!), b = one(m[2]!);
  return a && b ? `${a}-${b}` : null;
}
/** The LocalBusiness record (or its subtype) from the user's own facts. Opening hours only when every row reads
 * cleanly. No rating, no review, no image (the user's pictures are inline data). */
export function localBusiness(c: Content, url: string | null): Record<string, unknown> {
  const hours = c.hours.map(([d, t]) => { const a = ldDays(d), b = ldTimes(t); return a && b ? `${a} ${b}` : null; });
  const addr = c.address || c.area ? { '@type': 'PostalAddress', ...(c.address ? { streetAddress: c.address } : {}), ...(c.area ? { addressLocality: c.area } : {}) } : null;
  const ld: Record<string, unknown> = { '@context': 'https://schema.org', '@type': (c.type && LD_TYPE[c.type]) || 'LocalBusiness', name: c.name };
  if (c.sub) ld.description = c.sub;
  if (url) ld.url = url;
  if (c.phone) ld.telephone = c.phone.tel;
  if (c.email) ld.email = c.email;
  if (addr) ld.address = addr;
  if (hours.length && hours.every(Boolean)) ld.openingHours = hours;
  if (c.social.length) ld.sameAs = c.social.map(([, u]) => u);
  if (c.langs.length) ld.knowsLanguage = c.langs;
  return ld;
}
/** JSON for a script element: nothing in it can close the element or start markup. */
export const ldJson = (x: unknown) => JSON.stringify(x).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
/** sitemap.xml, only with the site's own address (a sitemap needs full addresses). */
export function sitemap(url: string, files: string[]): string {
  const base = url.replace(/\/+$/, '') + '/';
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.map(f => `  <url><loc>${esc(base + (f === 'index.html' ? '' : f))}</loc></url>`).join('\n')}\n</urlset>\n`;
}
export const robots = (url: string | null) => `User-agent: *\nAllow: /\n${url ? `Sitemap: ${url.replace(/\/+$/, '')}/sitemap.xml\n` : ''}`;
