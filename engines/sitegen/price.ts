// Product prices (Sebin, 2026-12-15, group 11 part 6D): currency, "from" and sale prices, read by rule. When the
// text is anything else ("free", "AED 18 per hour", "ask us"), it is shown exactly as the user wrote it.
export type Price =
  | { sure: false; text: string }
  | { sure: true; text: string; cur: string; amount: string; from: boolean; was: string | null };

/** Currency words to the form shown. Dhs and Dh are the dirham as people in the UAE write it. */
const CODES: Record<string, string> = { aed: 'AED', dhs: 'AED', dh: 'AED', dirham: 'AED', dirhams: 'AED', usd: 'USD', eur: 'EUR', gbp: 'GBP', inr: 'INR', sar: 'SAR', qar: 'QAR', kwd: 'KWD', omr: 'OMR', bhd: 'BHD', cad: 'CAD', aud: 'AUD', rs: 'INR' };
const SIGNS: Record<string, string> = { $: '$', '€': '€', '£': '£', '₹': '₹' };
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,7}(?:\.\d{1,2})?`;
const CUR = String.raw`[$€£₹]|aed|dhs?|dirhams?|usd|eur|gbp|inr|sar|qar|kwd|omr|bhd|cad|aud|rs\.?`;
/** One amount with its currency before or after it (or none). */
const ONE = new RegExp(String.raw`^(?:(${CUR})\s?(${NUM})|(${NUM})\s?(${CUR})?)$`, 'i');

function one(s: string): { cur: string; amount: string } | null {
  const m = ONE.exec(s.trim());
  if (!m) return null;
  const c = (m[1] ?? m[4] ?? '').toLowerCase().replace(/\.$/, ''), amount = (m[2] ?? m[3])!;
  return { cur: SIGNS[c] ?? CODES[c] ?? '', amount };
}
const show = (cur: string, amount: string) => (!cur ? amount : cur.length === 1 ? cur + amount : `${cur} ${amount}`);

/** Reads a price. Sure only when the whole text is one of: an amount; "from" (or "starting at", or a trailing +) and
 * an amount; a sale (now and was, in the usual wordings). Two amounts must share a currency, or the second takes the
 * first's. */
export function parsePrice(raw: string): Price {
  const text = raw.trim().slice(0, 40);
  if (!text) return { sure: false, text };
  const t = text.replace(/\s+/g, ' ');
  let m: RegExpExecArray | null;
  const sale = (now: string, was: string): Price => {
    const a = one(now), b = one(was);
    if (!a || !b) return { sure: false, text };
    const cur = a.cur || b.cur, cb = b.cur || cur;
    if (cur !== cb || Number(a.amount.replace(/,/g, '')) >= Number(b.amount.replace(/,/g, ''))) return { sure: false, text };
    return { sure: true, text, cur, amount: a.amount, from: false, was: b.amount };
  };
  if ((m = /^(?:now\s)?(.+?)\s?(?:\(was\s(.+?)\)|,?\swas\s(.+))$/i.exec(t))) return sale(m[1]!, (m[2] ?? m[3])!);
  if ((m = /^was\s(.+?),?\snow\s(.+)$/i.exec(t))) return sale(m[2]!, m[1]!);
  if ((m = /^(.+?)\s?(?:→|->)\s?(.+)$/.exec(t))) return sale(m[2]!, m[1]!);
  const from = /^(?:from|starting (?:at|from)|starts at)\s(.+)$/i.exec(t) ?? /^(.+?)\s?\+$/.exec(t);
  const a = one(from ? from[1]! : t);
  if (!a) return { sure: false, text };
  return { sure: true, text, cur: a.cur, amount: a.amount, from: !!from, was: null };
}
/** The price as shown: "AED 18", "From AED 120", or the user's text when unsure. The sale's old price is separate. */
export function priceLabel(p: Price): { now: string; was: string | null } {
  if (!p.sure) return { now: p.text, was: null };
  return { now: (p.from ? 'From ' : '') + show(p.cur, p.amount), was: p.was ? show(p.cur, p.was) : null };
}
