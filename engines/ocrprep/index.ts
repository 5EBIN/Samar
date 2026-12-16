// OCR clean-up (Localkit's own code, no library): deskew, Sauvola binarisation, upscale small text, contrast
// normalise, noise and border removal, crop to the text, and table ruling-line detection. Runs in the worker.
// See engines/ocrprep/prep.ts for each step and docs/DECISIONS.md (2026-12-14, group 10 part 2) for the measurements.
import { checkAbort, EngineError, type Engine } from '../types';
import { boxBlur, prepare, toGray, toPgm, type Bin, type Gray, type PrepInfo } from './prep';
import { blockRects, tableRules, type Rect } from './segment';
import { cropOrigin, cropText, planPage, type PlanBlock, type Script } from './plan';
import { scoreText, wordList, type WordScore } from './words';
import type { Box } from './xycut';

/** rgba: the page as RGBA pixels (from the canvas engine's 'pixels' op). photo: blur pixel noise first. segment: also
 *  split the cleaned page into text blocks (engines/ocrprep/segment.ts). */
export type OcrprepInput = { op: 'prepare'; rgba: Uint8Array; w: number; h: number; photo: boolean; segment?: boolean }
  /** The column path's page plan (engines/ocrprep/plan.ts), once per page: the page enlarged up to four times toward
   *  28 px letters, binarised once, split into cards and blocks, each block's crop (and its script runs' crops when
   *  a block mixes scripts) cut from that one image with 12 px of white round it. */
  | { op: 'plan'; rgba: Uint8Array; w: number; h: number; photo: boolean }
  /** Word checks on read text (engines/ocrprep/words.ts). */
  | { op: 'words'; texts: string[] };
/** pgm: the cleaned page as a binary PGM, which Tesseract reads directly. blocks: the text blocks on it in reading
 *  order, each with a margin of half a letter, as Tesseract's rectangle (asked for with segment). */
export type OcrprepOutput = { pgm: Uint8Array; info: PrepInfo; blocks?: Rect[] };
/** A crop: the image (PGM) and where its top-left pixel is on the planned page. */
export type Crop = { pgm: Uint8Array; origin: [number, number] };
export type PlannedBlock = Omit<PlanBlock, 'lines'> & { lines: number; crop?: Crop; runs?: { box: Box; script: Script | null; crop: Crop }[] };
/** page: the planned page's grey, kept only around its text ink and ruled lines (what the whole-page read reads). small: the text is too small to read well. */
export type PlanOutput = { page: Uint8Array; size: [number, number]; info: PrepInfo; letter: number; blocks: PlannedBlock[]; cards: Box[]; small: boolean };
export type WordsOutput = { scores: WordScore[]; dictionary: boolean };

/** Letter height the column path enlarges toward, and how far it may enlarge (Sebin 12-16: up to 4x, about 28 px). */
export const PLAN_LETTER = 28, PLAN_MAX_SCALE = 4;
/** Text whose pieces of ink are under this height after enlarging, counting at most two times the enlarging (more
 *  adds pixels, not detail), is too small to read reliably (Sebin 12-16: "still under 14 px"). */
export const SMALL_TEXT = 14, SMALL_COUNTS_SCALE = 2;
export const TOO_SMALL_TEXT = (inkHeight: number | undefined, scale: number) => inkHeight !== undefined && inkHeight > 0 && inkHeight * Math.min(scale, SMALL_COUNTS_SCALE) < SMALL_TEXT;

const MAX_SIDE = 4096;
/** Largest page after upscaling small text: about 16 megapixels, so the clean-up stays near 200 MB on a phone. */
const MAX_AREA = 16_000_000;

export const ocrprep: Engine<OcrprepInput, OcrprepOutput | PlanOutput | WordsOutput> = {
  id: 'ocrprep',
  license: 'MIT',
  runtime: 'js',
  async load() {},
  async run(input, _opts, signal) {
    if (input.op === 'words') {
      const dict = await wordList();
      return { scores: input.texts.map(t => scoreText(t, dict)), dictionary: !!dict };
    }
    if (input.op !== 'prepare' && input.op !== 'plan') throw new EngineError('Unknown operation.');
    const { rgba, w, h } = input;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 16 || h < 16 || w > MAX_SIDE || h > MAX_SIDE) throw new EngineError('That image is too small or too large.');
    if (!(rgba instanceof Uint8Array) || rgba.length !== w * h * 4) throw new EngineError('Could not read that image.');
    checkAbort(signal);
    if (input.op === 'plan') {
      const r = prepare(toGray(rgba, w, h), { denoise: !!input.photo, maxArea: MAX_AREA, binarise: false, letter: PLAN_LETTER, maxScale: PLAN_MAX_SCALE });
      checkAbort(signal);
      const p = planPage(r.image, r.info.letter, [...tableRules(r.info.table), ...(r.info.ruled ?? [])], !!input.photo);
      checkAbort(signal);
      if (p.text.w !== r.image.w || p.text.h !== r.image.h) throw new EngineError('Could not read that image.');
      const crop = (b: Box): Crop => ({ pgm: toPgm(cropText(p.text, b)), origin: cropOrigin(p.text, b) });
      const blocks: PlannedBlock[] = p.blocks.map(b => ({
        kind: b.kind, box: b.box, card: b.card, script: b.script, lines: b.lines.length,
        ...(b.kind === 'text' ? { crop: crop(b.box) } : {}),
        ...(b.script === 'mixed' ? { runs: b.lines.flatMap(l => l.runs.map(rn => ({ box: rn.box, script: rn.script, crop: crop(rn.box) }))) } : {}),
      }));
      // The whole-page read gets the straightened grey page where the plan found text or ruled lines (white elsewhere):
      // Tesseract's own single page threshold read receipts' digits better than ours (220.00 not 220.006). Crops for
      // the column path still come from the one binarised page.
      const page = toPgm(maskedGrey(r.image, p.page, Math.max(1, Math.round(r.info.letter / 8))));
      return { page, size: [p.text.w, p.text.h], info: r.info, letter: p.letter, blocks, cards: p.cards, small: TOO_SMALL_TEXT(r.info.inkHeight, r.info.scale) };
    }
    const r = prepare(toGray(rgba, w, h), { denoise: !!input.photo, maxArea: MAX_AREA, binarise: false });
    checkAbort(signal);
    const blocks = input.segment ? blockRects(r.image, r.info) : undefined;
    checkAbort(signal);
    return { pgm: toPgm(r.image), info: r.info, ...(blocks ? { blocks } : {}) };
  },
};


/** The grey page where the planned ink (grown by r pixels) is, white elsewhere. */
function maskedGrey(g: Gray, ink: Bin, r: number): Gray {
  const m = boxBlur({ w: ink.w, h: ink.h, d: ink.d.map(v => (v ? 255 : 0)) }, r);
  return { w: g.w, h: g.h, d: g.d.map((v, i) => (m.d[i]! > 0 ? v : 255)) };
}
