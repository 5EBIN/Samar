// Reading a page block by block (round 13 part C2): our own segmentation (engines/ocrprep/segment) gives the text
// blocks in reading order; each is read on its own by Tesseract as one block (page segmentation mode 6). With more
// than one language chosen, every block is first read with all of them; a block where one script clearly leads
// (Devanagari for Hindi, Arabic for Arabic, Latin for English: 85% of the letters or more) is then read again with
// that language alone, so a Hindi model never guesses at English words and the other way round. The second reads
// are grouped by language, so the worker changes languages at most once per language.
// The cells of one table row are joined by tabs and the rows of a table by line breaks, as the whole-page read does
// since group 10; other blocks are a blank line apart.
import type { Rect } from '@/engines/ocrprep/segment';
import type { Table } from '@/engines/ocrprep/prep';

export type Lang = 'eng' | 'hin' | 'ara';
export type { Rect };
export type BlockReader = (langs: Lang[], rect: Rect) => Promise<{ text: string; conf: number }>;

const SCRIPT: Record<Lang, RegExp> = { eng: /[A-Za-z]/gu, hin: /[ऀ-ॿ]/gu, ara: /[؀-ۿݐ-ݿࢠ-ࣿ]/gu };
/** The language whose script holds at least `share` of the letters in `text`, or null. */
export function leadingLang(text: string, langs: Lang[], share = 0.85): Lang | null {
  const counts = langs.map(l => (text.match(SCRIPT[l]) ?? []).length), total = counts.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const i = counts.indexOf(Math.max(...counts));
  return counts[i]! / total >= share ? langs[i]! : null;
}

/** The row of table `t` that a block's centre falls in, or -1 outside the table. */
export function tableRow(t: Table | null, r: Rect): number {
  if (!t || t.rows.length < 2 || t.cols.length < 2) return -1;
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  if (cx < t.cols[0]! || cx > t.cols[t.cols.length - 1]! || cy < t.rows[0]! || cy > t.rows[t.rows.length - 1]!) return -1;
  let k = 0; while (k < t.rows.length - 2 && cy > t.rows[k + 1]!) k++;
  return k;
}

/** Joins block texts: tabs within a table row, line breaks between table rows, blank lines otherwise. */
export function joinBlocks(items: { text: string; row: number }[]): string {
  let text = '', prev = -1, first = true;
  for (const { text: raw, row } of items) {
    const t = raw.replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
    if (!t) continue;
    const cell = row >= 0 ? t.replace(/\s*\n\s*/g, ' ') : t;
    text += first ? cell : row >= 0 && row === prev ? `\t${cell}` : row >= 0 && prev >= 0 ? `\n${cell}` : `\n\n${cell}`;
    first = false; prev = row;
  }
  return text;
}

/** Reads the blocks in order and joins them. */
export async function readBlocks(rects: Rect[], langs: Lang[], read: BlockReader, table: Table | null = null): Promise<{ text: string; confidence: number }> {
  const out: { text: string; conf: number }[] = [];
  for (const r of rects) out.push(await read(langs, r));
  if (langs.length > 1) {
    const lead = out.map(o => leadingLang(o.text, langs));
    for (const lang of langs) for (let i = 0; i < rects.length; i++) if (lead[i] === lang) out[i] = await read([lang], rects[i]!);
  }
  const confs = out.filter(o => o.text.trim()).map(o => o.conf);
  return {
    text: joinBlocks(out.map((o, i) => ({ text: o.text, row: tableRow(table, rects[i]!) }))),
    confidence: confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : 0,
  };
}
