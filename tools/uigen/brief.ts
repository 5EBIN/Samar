// The fuller brief (Sebin, 2026-12-13, group 2): every field optional. Each parser turns what the user typed into
// clean values and names what it left out and why, so a mistyped phone number never becomes a broken link and an
// empty field never becomes a placeholder section.

/** A field parser's result: the values kept, and one plain note per thing left out. */
export type Parsed<T> = { v: T; notes: string[] };
const MAX = 300;
const clip = (s: string, n = MAX) => s.trim().slice(0, n);
const lines = (t: string, n: number) => t.split('\n').map(l => l.trim()).filter(Boolean).slice(0, n);

/** Opening hours, one line each: "Mon–Fri: 8am–6pm", "Sat | 9:00–14:00" or "Sunday — closed". A colon only splits
 * when a space follows it, so "8:00" stays whole; a line with no separator is kept as one line. */
export function parseHours(t: string): [string, string][] {
  return lines(t, 10).map(l => {
    const m = l.match(/^(.{1,40}?)(?::\s+|\s+\|\s+|\s+[—–-]\s+|\t)(.+)$/);
    return (m ? [clip(m[1]!, 40), clip(m[2]!, 60)] : [clip(l, 80), '']) as [string, string];
  });
}

/** Services or menu items with prices, one per line: "Flat white — AED 16 — double shot", "Haircut: 90",
 * "Consultation | 250 | 30 minutes". The first part is the name; the first later part with a digit (or "free") is the
 * price; the rest is a note. */
export function parseItems(t: string): [string, string, string][] {
  return lines(t, 24).map(l => {
    const parts = l.split(/\s*\|\s*|\s+[—–]\s+|\s+-\s+|:\s+|\t/).map(x => x.trim()).filter(Boolean);
    const name = parts.shift() ?? '', pi = parts.findIndex(x => /\d|^free$/i.test(x));
    const price = pi >= 0 ? parts.splice(pi, 1)[0]! : '';
    return [clip(name, 80), clip(price, 30), clip(parts.join(' · '), 160)] as [string, string, string];
  }).filter(x => x[0]);
}

/** A phone number as typed ("+971 4 123 4567") and its tel: link digits; null when it is not a phone number. */
export function parsePhone(t: string): { show: string; tel: string } | null {
  const s = t.trim();
  if (!s) return null;
  if (!/^\+?[0-9 ().-]{5,25}$/.test(s)) return null;
  const d = s.replace(/[^0-9]/g, '');
  return d.length >= 5 && d.length <= 15 ? { show: clip(s, 30), tel: (s.startsWith('+') ? '+' : '') + d } : null;
}
export const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
export const parseEmail = (t: string) => { const s = t.trim(); return s && s.length <= 120 && EMAIL.test(s) ? s : null; };

/** Social sites by host, so a link shows as "Instagram", not a long address. */
const SITES: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, 'Instagram'], [/(^|\.)facebook\.com$|(^|\.)fb\.com$/, 'Facebook'], [/(^|\.)(x|twitter)\.com$/, 'X'],
  [/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)linkedin\.com$/, 'LinkedIn'], [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'YouTube'],
  [/(^|\.)wa\.me$|(^|\.)whatsapp\.com$/, 'WhatsApp'], [/(^|\.)pinterest\.com$/, 'Pinterest'], [/(^|\.)threads\.net$/, 'Threads'],
  [/(^|\.)github\.com$/, 'GitHub'], [/(^|\.)behance\.net$/, 'Behance'], [/(^|\.)dribbble\.com$/, 'Dribbble'], [/(^|\.)snapchat\.com$/, 'Snapchat'],
];
/** Social links, one per line, as an address ("instagram.com/cornerbean" or https://…) or "Label: address". Only
 * https links are kept; http:, javascript: and anything that is not a web address are left out with a note. */
export function parseSocial(t: string): Parsed<[string, string][]> {
  const v: [string, string][] = [], notes: string[] = [];
  for (const l of lines(t, 10)) {
    const m = l.match(/^([^:/]{1,30}):\s+(.+)$/), label = m ? m[1]!.trim() : '', raw = (m ? m[2]! : l).trim();
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'https://' + raw;
    let u: URL | null = null;
    try { u = new URL(withScheme); } catch { /* left out below */ }
    if (!u || u.protocol !== 'https:' || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) || u.username || u.password) { notes.push(`“${clip(l, 40)}” is not an https web address`); continue; }
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    const name = label || SITES.find(s => s[0].test(host))?.[1] || host;
    v.push([clip(name, 30), u.href.slice(0, 300)]);
  }
  return { v, notes };
}

/** Languages spoken, as a list ("English, Arabic and Hindi"). */
export const parseLangs = (t: string) => t.split(/,|;|\/|\band\b|\n/i).map(x => clip(x, 30)).filter(Boolean).slice(0, 8);
export const andList = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x.at(-1)}` : x[0] ?? '');

export const TONES = ['auto', 'friendly', 'professional', 'playful', 'calm', 'bold', 'elegant'] as const;
export type Tone = (typeof TONES)[number];
