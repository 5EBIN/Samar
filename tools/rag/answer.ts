// Answer box, stage 1 (Sebin's plan of 2026-12-16, part 4; behind the `rag-answer` flag).
// It never writes an answer. It takes the passages that search already returned (retrieval is not touched), picks the
// sentences closest in meaning to the question, and copies one span out of them word for word, behind a label from the
// fixed GLUE list below. When nothing clears the checks it says exactly NOT_FOUND.
// Design rules (patent watch): no part-of-speech or chunk-based rewriting of the question into a statement, and no
// word-by-word decoder. The shown text is always: one label from GLUE + a span copied from a source + quote marks.
import { tokens, type Chunk } from './search';

export const NOT_FOUND = 'Not found in your files';

export type QType = 'hours' | 'price' | 'place' | 'contact' | 'duration' | 'yesno' | 'other';

/** The only words the answer box adds of its own. Committed list; the self-check refuses anything else. */
export const LABELS: Readonly<Record<QType, string>> = {
  hours: 'Opening hours: ', price: 'Price: ', place: 'Where: ', contact: 'Contact: ',
  duration: 'How long: ', yesno: 'Your files say: ', other: 'Best match: ',
};
export const QUOTE_OPEN = '“';
export const QUOTE_CLOSE = '”';
export const GLUE: readonly string[] = [...Object.values(LABELS), QUOTE_OPEN, QUOTE_CLOSE];

/** A sentence of a passage, with where it sits in the passage text, so a span can be checked against the source. */
export type Sentence = { chunk: number; src: string; loc: string; text: string };
export type Answer =
  | { found: true; type: QType; label: string; span: string; quotes: Sentence[]; shown: string }
  | { found: false; type: QType; shown: typeof NOT_FOUND };

/** Words that only say what kind of answer is wanted. They do not count toward "the sentence is about the question". */
const TYPE_WORDS = new Set(tokens(`time times open opening opens close closing closed hours hour when what weekday weekdays weekend
  monday tuesday wednesday thursday friday saturday sunday mondays sundays saturdays today tomorrow cut off cutoff deadline latest earliest
  much price prices cost costs pay spend fee fees charge charges amount
  where address located location place find country countries city cities branch
  phone number call email mail contact reach write
  long quickly soon fast many take takes days weeks months hours minutes years`));

const ROW = /^row \d+$/;

/** Question type by fixed rules, in order: a yes/no opening wins, then the cue words. */
export function questionType(q: string): QType {
  const s = q.trim().toLowerCase();
  if (/^(do|does|did|is|are|was|were|can|could|will|would|have|has|should)\b/.test(s)) return 'yesno';
  if (/^how (long|quickly|soon|fast)\b|^how many (minutes|hours|days|weeks|months|years)\b/.test(s)) return 'duration';
  if (/\b(how much|price|prices|cost|costs|fee|fees|charge|spend)\b/.test(s)) return 'price';
  if (/\b(phone|call|e-?mail|contact|reach|write to)\b|\bnumber\b/.test(s)) return 'contact';
  if (/\b(open|opening|close|closing|hours|what time|cut-?off)\b|^when\b/.test(s)) return 'hours';
  if (/^where\b|^which (country|countries|city|cities|branch|place)\b|\baddress\b/.test(s)) return 'place';
  return 'other';
}

/** Splits passage text into sentences (and clauses after ";"), keeping the exact characters. A table row stays whole. */
export function sentences(chunks: Chunk[]): Sentence[] {
  const out: Sentence[] = [];
  chunks.forEach((c, i) => {
    if (ROW.test(c.loc)) { out.push({ chunk: i, src: c.src, loc: c.loc, text: c.text }); return; }
    // A sentence ends at . ! ? followed by a space or the end, so "2.5" or "e.g." stays inside one; ";" ends a clause.
    for (const part of c.text.split(/(?<=[.!?])\s+|(?<=;)\s*|\n+/)) {
      const t = part.trim().replace(/^[#>*\-\s]+/, '');
      if (t.length >= 3 && /[\p{L}\p{N}]/u.test(t)) out.push({ chunk: i, src: c.src, loc: c.loc, text: t });
    }
  });
  return out;
}

const DAY = '(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)[a-z]*';
const TIME = '\\d{1,2}(?:[:.]\\d{2})?\\s?(?:am|pm|AM|PM)';
const HOURS_RE = new RegExp(`${DAY}(?:\\s?[–-]\\s?${DAY})?,?\\s+${TIME}\\s?(?:[–-]|to)\\s?${TIME}`, 'g');
const AT_TIME_RE = new RegExp(`\\b(?:before|after|until|till|by|from)\\s+${TIME}`, 'i');
const MONEY_RE = /(?:AED|USD|EUR|GBP|INR|SAR|Rs\.?|\$|€|£)\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:AED|dirhams?|USD|dollars?|euros?)/;
const DURATION_RE = /(?:\b(?:within|in|up to)\s+)?\b\d+(?:\s?(?:to|–|-)\s?\d+)?\s?(?:business |working )?(?:minutes?|hours?|days?|weeks?|months?|years?)\b|\b\d+-(?:minute|hour|day|week|month|year)\b|\b(?:one|two|three|four|five|six|seven|ten|twelve)\s(?:minutes?|hours?|days?|weeks?|months?|years?)\b/i;
const PHONE_RE = /\+?\d[\d ()-]{6,}\d/;
const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const PLACE_RES = [
  /\b(?:is|are)\s+(?:located\s+)?(?:at|in)\s+([^;]+?)(?:\.\s|\.$|;|$)/,
  /\bships?\s+to\s+([^;.]+)/i,
  /\b((?:from|on|in) the [\w -]+? (?:page|screen|menu|tab|app))\b/i,
  /\b(under [A-Z][^;.]*)/,
];

const DAY_OF: Record<string, RegExp> = {
  weekday: /^Mon/, monday: /^Mon/, tuesday: /^(Mon|Tue)/, wednesday: /^(Mon|Wed)/, thursday: /^(Mon|Thu)/, friday: /^(Mon|Fri)/,
  saturday: /^Sat/, sunday: /^Sun/, weekend: /^(Sat|Sun)/,
};

/** Copies the typed span out of one sentence, or null. Every return value is a slice of `s` (or of a field of a row). */
function extract(type: QType, q: string, s: Sentence): string | null {
  const t = s.text, ql = q.toLowerCase();
  const row = ROW.test(s.loc) ? t.split(' · ').map(f => { const k = f.indexOf(': '); return k > 0 ? { key: f.slice(0, k), val: f.slice(k + 2), field: f } : null; }).filter(f => f) as { key: string; val: string; field: string }[] : null;
  switch (type) {
    case 'hours': {
      const all = [...t.matchAll(HOURS_RE)];
      if (all.length) {
        const want = Object.entries(DAY_OF).filter(([d]) => new RegExp(`\\b${d}s?\\b`).test(ql)).map(([, r]) => r);
        const pick = want.length ? all.filter(m => want.some(r => r.test(m[0]))) : all;
        if (pick.length === 1) return pick[0]![0];
        if (pick.length > 1) return t.slice(pick[0]!.index, pick.at(-1)!.index! + pick.at(-1)![0].length);
        return null;
      }
      return t.match(AT_TIME_RE)?.[0] ?? null;
    }
    case 'price': {
      if (row) { const f = row.find(f => /price|cost|amount|fee|rate/i.test(f.key) && /\d/.test(f.val)); return f ? f.val : null; }
      return t.match(MONEY_RE)?.[0] ?? null;
    }
    case 'duration': return row ? null : t.match(DURATION_RE)?.[0] ?? null;
    case 'contact': {
      const wantMail = /e-?mail|write/.test(ql), wantPhone = /phone|call|number/.test(ql);
      const mail = t.match(EMAIL_RE)?.[0], phone = t.match(PHONE_RE)?.[0]?.trim();
      return (wantMail ? mail : wantPhone ? phone : mail ?? phone) ?? null;
    }
    case 'place': {
      if (row) return null;
      for (const re of PLACE_RES) { const m = t.match(re); if (m) return (m[1] ?? m[0]).trim(); }
      return null;
    }
    case 'yesno': {
      if (row) {
        const qt = new Set(tokens(q));
        const f = row.find(f => { const kt = tokens(f.key.replace(/_/g, ' ')); return kt.length > 0 && kt.every(k => qt.has(k) || ['in', 'is'].includes(k)); });
        return f ? f.field : null;
      }
      return trimEnd(t);
    }
    case 'other': return row ? null : trimEnd(t);
  }
}

const trimEnd = (t: string) => t.replace(/[.;!?]+$/, '').trim();

/** How much of the question's own subject (its words minus the answer-type words) the sentence or its row mentions. */
export function coverage(q: string, s: string): number {
  const want = [...new Set(tokens(q).filter(w => !TYPE_WORDS.has(w)))];
  if (!want.length) return 1;
  const have = new Set(tokens(s));
  return want.filter(w => have.has(w)).length / want.length;
}

/** Score floors, set before the eval's first run (not tuned on it). */
export const MIN_COS = 0.3;
export const MIN_COVER = 0.5;   // more than half the subject words must appear (strictly greater)
export const MMR_LAMBDA = 0.7;
export const TOP = 5;

export type Embed = (texts: string[]) => Promise<Float32Array[]> | Float32Array[];
const cos = (a: Float32Array, b: Float32Array) => { let s = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { s += a[i]! * b[i]!; na += a[i]! ** 2; nb += b[i]! ** 2; } return na && nb ? s / Math.sqrt(na * nb) : 0; };

/** Ranks sentences by meaning (cosine to the question), breaks near-ties by TextRank centrality, and picks TOP with MMR. */
export function rankSentences(qv: Float32Array, vecs: Float32Array[]): number[] {
  const n = vecs.length, sim = vecs.map(v => cos(qv, v));
  // TextRank: a few power iterations over the sentence-similarity graph (weights clipped at 0).
  const W = vecs.map((a, i) => vecs.map((b, j) => (i === j ? 0 : Math.max(0, cos(a, b)))));
  const out = W.map(r => r.reduce((x, y) => x + y, 0) || 1);
  let pr = new Array<number>(n).fill(1 / Math.max(1, n));
  for (let it = 0; it < 20; it++) pr = pr.map((_, i) => 0.15 / n + 0.85 * W.reduce((s, r, j) => s + (r[i]! / out[j]!) * pr[j]!, 0));
  const order = [...sim.keys()].sort((a, b) => (Math.round(sim[b]! * 100) - Math.round(sim[a]! * 100)) || pr[b]! - pr[a]!);
  const picked: number[] = [];
  while (picked.length < Math.min(TOP, n)) {
    let best = -1, bestScore = -Infinity;
    for (const i of order) {
      if (picked.includes(i)) continue;
      const red = picked.length ? Math.max(...picked.map(j => cos(vecs[i]!, vecs[j]!))) : 0;
      const sc = MMR_LAMBDA * sim[i]! - (1 - MMR_LAMBDA) * red;
      if (sc > bestScore) { bestScore = sc; best = i; }
    }
    picked.push(best);
  }
  return picked;
}

/** Checks the shown text is only a label from GLUE, quote marks, and a span found word for word in a quoted source
 * sentence that is itself in one of the passages. Anything else becomes NOT_FOUND. */
export function selfCheck(a: Answer, chunks: Chunk[]): boolean {
  if (!a.found) return a.shown === NOT_FOUND;
  if (!Object.values(LABELS).includes(a.label)) return false;
  if (a.shown !== a.label + QUOTE_OPEN + a.span + QUOTE_CLOSE) return false;
  if (!a.span || !a.quotes.some(s => s.text.includes(a.span))) return false;
  return a.quotes.every(s => chunks[s.chunk]?.text.includes(s.text) === true);
}

/** The answer for a question over the passages search returned. `embed` is blink (the model file search already uses). */
export async function answer(q: string, chunks: Chunk[], embed: Embed): Promise<Answer> {
  const type = questionType(q);
  const sents = sentences(chunks);
  const none: Answer = { found: false, type, shown: NOT_FOUND };
  if (!q.trim() || !sents.length) return none;
  const [qv, ...vecs] = await embed([q, ...sents.map(s => s.text)]);
  for (const i of rankSentences(qv!, vecs)) {
    const s = sents[i]!;
    // The subject must be in the sentence itself when the sentence is the answer (yes/no, other); for a typed span it may
    // be anywhere in the sentence's passage (a heading or the sentence before names it).
    const about = type === 'yesno' || type === 'other' ? s.text : chunks[s.chunk]!.text;
    if (cos(qv!, vecs[i]!) < MIN_COS || !(coverage(q, about) > MIN_COVER)) continue;
    const span = extract(type, q, s);
    if (!span) continue;
    const label = LABELS[type];
    const a: Answer = { found: true, type, label, span, quotes: [s], shown: label + QUOTE_OPEN + span + QUOTE_CLOSE };
    return selfCheck(a, chunks) ? a : none;
  }
  return none;
}

/** The answer box as a TextHeads `answer` (part 5): the copied span, or null. p is 1 for a span that passed every check
 * (rules decide, not a score), 0 otherwise. */
export async function answerSpan(q: string, passages: readonly { text: string; src?: string; loc?: string }[], embed: Embed): Promise<{ span: string | null; p: number }> {
  const a = await answer(q, passages.map(p => ({ src: p.src ?? '', loc: p.loc ?? '', text: p.text })), embed);
  return a.found ? { span: a.span, p: 1 } : { span: null, p: 0 };
}
