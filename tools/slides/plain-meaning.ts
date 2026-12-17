// The meaning model's part in reading plain text (Sebin, 12-17: "for whatever couldn't be sorted by these
// mechanisms can blink help?"). blink-8M, already shipped, loads in the background only once plain text is used.
// It only reads text: which sentence of a paragraph goes on the slide, whether two heading-less paragraphs in a row
// are on the same subject (one slide), and which of the rule-found word runs best names a heading-less slide. It
// never sees, picks, scores or compares a layout or a slide type: the outline it helps write is typed by the rules.
import type { Hints, Open } from './plain';
import { plainToMarkdown } from './plain';

export type Embed = (texts: string[]) => Promise<Float32Array[]>;
const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };
const unit = (v: Float32Array) => { const n = Math.sqrt(dot(v, v)) || 1; return v.map(x => x / n); };

/** Two paragraphs share a slide at this similarity or more (same subject about 0.55 to 0.65, different 0.1 to 0.3
 *  on blink-8M in tests/unit/slides/plain-meaning.test.ts). */
export const SAME = 0.45;
/** Another sentence goes on the slide in place of the first only when it is this much closer to the paragraph. */
export const MARGIN = 0.05;
/** A sentence that leans on the one before it never goes on the slide alone. */
const LEANS = /^(this|these|that|those|it|its|they|their|so|also|but|and|then|thus|however|because)\b/i;

export async function meaningHints(text: string, embed: Embed): Promise<Hints> {
  const open: Open = { paras: [], pairs: [], untitled: [] };
  plainToMarkdown(text, {}, open);
  const hints: Hints = { key: new Map(), join: new Set(), title: new Map() };
  // Key sentences, and same-subject neighbours.
  const items = [...open.paras.flatMap(p => [p.text, ...p.sentences]), ...open.pairs.flat()];
  if (items.length) {
    const vs = (await embed(items)).map(unit), at = new Map(items.map((t, i) => [t, vs[i]!]));
    for (const p of open.paras) {
      const pv = at.get(p.text)!, sims = p.sentences.map(x => dot(at.get(x)!, pv));
      let best = 0;
      sims.forEach((v, i) => { if (!LEANS.test(p.sentences[i]!) && v > sims[best]! + MARGIN) best = i; });
      if (best) hints.key!.set(p.text, best);
    }
    for (const [a, b] of open.pairs) if (dot(at.get(a)!, at.get(b)!) >= SAME) hints.join!.add(b);
  }
  // Titles for heading-less slides, as they stand after the joins.
  const second: Open = { paras: [], pairs: [], untitled: [] };
  plainToMarkdown(text, hints, second);
  const ts = second.untitled.filter(u => u.candidates.length > 1);
  if (ts.length) {
    const flat = ts.flatMap(u => [u.text, ...u.candidates]), vs = (await embed(flat)).map(unit);
    let i = 0;
    for (const u of ts) {
      const tv = vs[i++]!, cs = u.candidates.map(() => vs[i++]!);
      // The rules' order breaks ties; the model moves a run up only when it is clearly closer to the slide's text.
      let best = 0;
      cs.forEach((v, k) => { if (dot(v, tv) > dot(cs[best]!, tv) + MARGIN) best = k; });
      const c = u.candidates[best]!;
      hints.title!.set(u.text, c[0]!.toUpperCase() + c.slice(1));
    }
  }
  return hints;
}
