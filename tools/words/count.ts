// Counting for the word counter, shared by the tool and the text-count engine that runs it in the worker. Words and
// sentences come from Intl.Segmenter, so Arabic, Hindi, Chinese and Thai are counted by the browser's own rules;
// characters are what a reader sees (grapheme clusters).
import { STOP } from '../ats/tool';

export const READ_WPM = 238;
export const SPEAK_WPM = 140;

type Seg = { segment: string; isWordLike?: boolean };
const segs = (t: string, g: 'word' | 'sentence' | 'grapheme'): Seg[] | null => {
  try { return [...new Intl.Segmenter(undefined, { granularity: g }).segment(t)]; } catch { return null; }
};

export type Counts = { words: number; chars: number; noSpaces: number; sentences: number; paragraphs: number; readingSec: number; speakingSec: number; top: [string, number][] };

/** Scripts written without spaces between words, where the segmenter's own word breaks are the words. */
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const WORD_LIKE = /[\p{L}\p{N}]/u;
/** Words as Word, Google Docs and wc count them (group 11 part 5): one per space-separated run that holds a letter or a
 * digit, so "state-of-the-art", "don't", an email address or a link is one word. In scripts written without spaces
 * (Chinese, Japanese, Thai and the like) the segmenter's word breaks are used instead. */
function wordCount(t: string, wordSegs: Seg[] | null): number {
  let n = 0;
  for (const run of t.split(/\s+/u)) {
    if (!WORD_LIKE.test(run)) continue;
    if (wordSegs && NO_SPACES.test(run)) n += segs(run, 'word')!.filter(s => s.isWordLike).length;
    else n++;
  }
  return n;
}
/** Sentence breaks, except one inside a run with no space after it (a link's "?q=1", a version "v1.2"). */
function sentenceCount(t: string, sentSegs: Seg[]): number {
  let n = 0, prev = '';
  for (const s of sentSegs) {
    if (!s.segment.trim()) { prev = s.segment; continue; }
    if (n && /[.?!]$/.test(prev) && /^[\p{L}\p{N}]/u.test(s.segment)) { prev = s.segment; continue; }
    n++; prev = s.segment;
  }
  return n;
}

export function countText(t: string): Counts {
  const wordSegs = segs(t, 'word');
  const ws = wordSegs ? wordSegs.filter(s => s.isWordLike).map(s => s.segment) : (t.match(/\S+/g) ?? []);
  const nWords = wordCount(t, wordSegs);
  const gs = segs(t, 'grapheme')?.map(s => s.segment) ?? [...t];
  const sentSegs = segs(t, 'sentence');
  const sentences = sentSegs ? sentenceCount(t, sentSegs) : (t.match(/[^.!?。！？]+[.!?。！？]*/g) ?? []).filter(s => s.trim()).length;
  const freq = new Map<string, number>();
  for (const w of ws) {
    const k = w.toLowerCase();
    if ([...k].length > 3 && !STOP.has(k)) freq.set(k, (freq.get(k) ?? 0) + 1);
  }
  return {
    words: nWords,
    chars: gs.length,
    noSpaces: gs.filter(g => !/^\s+$/u.test(g)).length,
    sentences,
    paragraphs: t.split(/\n\s*\n/).filter(s => s.trim()).length,
    readingSec: nWords / READ_WPM * 60,
    speakingSec: nWords / SPEAK_WPM * 60,
    top: [...freq].sort((a, b) => b[1] - a[1]).slice(0, 8),
  };
}

/** "12 sec" under a minute (at least 1 sec once there is a word), whole minutes after. */
export const duration = (sec: number) => sec <= 0 ? '0 sec' : sec < 60 ? `${Math.max(1, Math.round(sec))} sec` : `${Math.round(sec / 60)} min`;

