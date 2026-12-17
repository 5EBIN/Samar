// Weak words shown, not hidden (Sebin 12-16, item a): the words Tesseract was less than WEAK_BELOW sure of are marked in
// the result view (faded, underlined, with their confidence in a tooltip). Copied and saved text has no marks.

/** Words read with a confidence under this are marked in the result view. */
export const WEAK_BELOW = 60;
export type WeakMark = { start: number; end: number; conf: number };
export type ReadWord = { text: string; conf: number };

/** Character ranges in `text` of the words read with a confidence under `below`. Each whitespace-separated token of the
 *  text is matched to an unused read word with the same text, looking forward from the last match first (the text is
 *  mostly in read order) and then from the start. Tokens that are not read words (notes such as an ID number's hint,
 *  table tabs, page headers) match nothing and are never marked. */
export function weakMarks(text: string, words: ReadWord[], below = WEAK_BELOW): WeakMark[] {
  const used = new Uint8Array(words.length), out: WeakMark[] = [];
  let last = -1;
  for (const m of text.matchAll(/\S+/gu)) {
    const t = m[0];
    let j = -1;
    for (let k = last + 1; k < words.length; k++) if (!used[k] && words[k]!.text === t) { j = k; break; }
    if (j < 0) for (let k = 0; k <= last && k < words.length; k++) if (!used[k] && words[k]!.text === t) { j = k; break; }
    if (j < 0) continue;
    used[j] = 1; last = j;
    const c = words[j]!.conf;
    if (c < below) out.push({ start: m.index!, end: m.index! + t.length, conf: Math.round(c) });
  }
  return out;
}

/** The text cut into plain and weak pieces, for the result view. */
export function weakPieces(text: string, marks: WeakMark[]): { text: string; conf?: number }[] {
  const out: { text: string; conf?: number }[] = [];
  let at = 0;
  for (const m of [...marks].sort((a, b) => a.start - b.start)) {
    if (m.start < at || m.end > text.length) continue;
    if (m.start > at) out.push({ text: text.slice(at, m.start) });
    out.push({ text: text.slice(m.start, m.end), conf: m.conf });
    at = m.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
