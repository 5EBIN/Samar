// The column path (OCR column layout fix, Sebin 12-16): the page plan's blocks (engines/ocrprep/plan.ts) are read one
// by one in reading order, each from its own crop of the one binarised page.
// - A block is read as one block (page segmentation mode 6). With more than one language chosen, it is read with each
//   language's model on its own (never two at once) and the read with the better mean confidence times share of
//   letters in that language's script is kept.
// - A block whose lines mix scripts (a bilingual label: "नाम / Name:") is read run by run instead, each run of one
//   script on its own line (mode 7) with that script's language.
// - A line whose words' mean confidence is under 40 is shown as [unreadable]; codes as [QR], pictures as [photo].
// Reads are grouped by language, so Tesseract changes language at most once per language per page.
import type { Lang, OcrLine } from '@/engines/tesseract';
import type { PlanOutput, PlannedBlock } from '@/engines/ocrprep';
import type { Script } from '@/engines/ocrprep/plan';
import type { Box } from '@/engines/ocrprep/xycut';
import type { Table } from '@/engines/ocrprep/prep';
import { joinBlocks, tableRow } from './segmented';

/** A line whose words' mean confidence is under this is not shown (Sebin 12-16). */
export const UNREADABLE_BELOW = 40;
export const UNREADABLE = '[unreadable]', QR = '[QR]', PHOTO = '[photo]';
export type ReadFn = (image: Uint8Array, lang: Lang, psm: 6 | 7) => Promise<{ text: string; conf: number; lines: OcrLine[] }>;
/** What was read where, for the debug picture and the tests: box on the planned page, how it was read. */
export type BlockRead = { box: Box; kind: PlannedBlock['kind']; lang: Lang | null; psm: 6 | 7 | null; script: PlannedBlock['script']; text: string; conf: number };

const SCRIPT: Record<Lang, RegExp> = { eng: /[A-Za-z]/gu, hin: /[ऀ-ॿ]/gu, ara: /[؀-ۿݐ-ݿࢠ-ࣿ]/gu };
const LETTER = /[\p{L}]/gu;
/** Share of the letters in `text` that are in `lang`'s script (1 when there are no letters). */
export function scriptShare(text: string, lang: Lang): number {
  const all = (text.match(LETTER) ?? []).length;
  return all ? (text.match(SCRIPT[lang]) ?? []).length / all : 1;
}
const langOf = (s: Script | null, langs: Lang[]): Lang | null => s === 'deva' && langs.includes('hin') ? 'hin' : s === 'latin' && langs.includes('eng') ? 'eng' : null;

/** Lines of a read as text: words joined by spaces; a line under UNREADABLE_BELOW is [unreadable]. Returns the text
 *  and the confidences of the words shown. */
export function linesText(lines: OcrLine[]): { text: string; confs: number[] } {
  const out: string[] = [], confs: number[] = [];
  for (const l of lines) {
    const ws = l.words.filter(w => w.text.trim());
    if (!ws.length) continue;
    const mean = ws.reduce((s, w) => s + w.conf, 0) / ws.length;
    if (mean < UNREADABLE_BELOW) { out.push(UNREADABLE); continue; }
    out.push(ws.map(w => w.text).join(' ')); confs.push(...ws.map(w => w.conf));
  }
  return { text: out.join('\n'), confs };
}

type Job = { image: Uint8Array; lang: Lang; psm: 6 | 7; done?: { text: string; confs: number[] } };

/** Reads the planned blocks; returns the page text, its mean word confidence and what was read where. */
/** table: a ruled table on the page (tools/ocr/tool realTable): blocks in one of its rows are joined by tabs, its rows by
 *  line breaks, as the whole-page read does since group 10. */
export async function readColumns(plan: PlanOutput, langs: Lang[], read: ReadFn, onProgress?: (p: number) => void, table: Table | null = null): Promise<{ text: string; confidence: number; reads: BlockRead[]; table: boolean }> {
  const jobs: Job[] = [];
  const perBlock = plan.blocks.map(b => {
    if (b.kind !== 'text' || !b.crop) return { b, kind: 'region' as const };
    if (b.script === 'mixed' && b.runs?.length && langs.length > 1) {
      return { b, kind: 'runs' as const, runs: b.runs.map(r => {
        const l = langOf(r.script, langs);
        const js = (l ? [l] : langs).map(lang => { const j: Job = { image: r.crop.pgm, lang, psm: 7 }; jobs.push(j); return j; });
        return { r, js };
      }) };
    }
    const js = langs.map(lang => { const j: Job = { image: b.crop!.pgm, lang, psm: 6 }; jobs.push(j); return j; });
    return { b, kind: 'block' as const, js };
  });
  let n = 0;
  for (const lang of langs) for (const j of jobs) if (j.lang === lang) {
    const r = await read(j.image, lang, j.psm);
    j.done = linesText(r.lines);
    onProgress?.(++n / jobs.length);
  }
  const best = (js: Job[]) => js.reduce((a, j) => {
    const score = (x: Job) => { const c = x.done!.confs; return c.length ? (c.reduce((s, v) => s + v, 0) / c.length) * scriptShare(x.done!.text, x.lang) : 0; };
    return score(j) > score(a) ? j : a;
  });
  const parts: { text: string; row: number }[] = [], confs: number[] = [], reads: BlockRead[] = [];
  const rowOf = (b: Box) => tableRow(table, { left: b.x0, top: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 });
  for (const p of perBlock) {
    if (p.kind === 'region') {
      const t = p.b.kind === 'qr' ? QR : PHOTO;
      parts.push({ text: t, row: -1 }); reads.push({ box: p.b.box, kind: p.b.kind, lang: null, psm: null, script: null, text: t, conf: 0 });
      continue;
    }
    if (p.kind === 'block') {
      const j = best(p.js);
      if (!j.done!.text) continue;
      parts.push({ text: j.done!.text, row: rowOf(p.b.box) }); confs.push(...j.done!.confs);
      reads.push({ box: p.b.box, kind: 'text', lang: j.lang, psm: 6, script: p.b.script, text: j.done!.text, conf: mean(j.done!.confs) });
      continue;
    }
    // Runs: each line's runs side by side, lines one below the other.
    const lines: { y: number; texts: string[] }[] = [];
    for (const { r, js } of p.runs) {
      const j = best(js), t = j.done!.text.replace(/\n/g, ' ');
      if (!t) continue;
      confs.push(...j.done!.confs);
      reads.push({ box: r.box, kind: 'text', lang: j.lang, psm: 7, script: r.script, text: t, conf: mean(j.done!.confs) });
      const cy = (r.box.y0 + r.box.y1) / 2, h = r.box.y1 - r.box.y0;
      const line = lines.find(l => Math.abs(l.y - cy) < h / 2);
      if (line) line.texts.push(t); else lines.push({ y: cy, texts: [t] });
    }
    const t = lines.map(l => l.texts.join(' ')).join('\n');
    if (t) parts.push({ text: t, row: rowOf(p.b.box) });
  }
  return { text: joinBlocks(parts), confidence: Math.round(mean(confs)), reads, table: parts.some(p => p.row >= 0) };
}
const mean = (a: number[]) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
