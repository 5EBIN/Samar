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

export function countText(t: string): Counts {
  const wordSegs = segs(t, 'word');
  const ws = wordSegs ? wordSegs.filter(s => s.isWordLike).map(s => s.segment) : (t.match(/\S+/g) ?? []);
  const gs = segs(t, 'grapheme')?.map(s => s.segment) ?? [...t];
  const sentSegs = segs(t, 'sentence');
  const sentences = sentSegs ? sentSegs.filter(s => s.segment.trim()).length : (t.match(/[^.!?。！？]+[.!?。！？]*/g) ?? []).filter(s => s.trim()).length;
  const freq = new Map<string, number>();
  for (const w of ws) {
    const k = w.toLowerCase();
    if ([...k].length > 3 && !STOP.has(k)) freq.set(k, (freq.get(k) ?? 0) + 1);
  }
  return {
    words: ws.length,
    chars: gs.length,
    noSpaces: gs.filter(g => !/^\s+$/u.test(g)).length,
    sentences,
    paragraphs: t.split(/\n\s*\n/).filter(s => s.trim()).length,
    readingSec: ws.length / READ_WPM * 60,
    speakingSec: ws.length / SPEAK_WPM * 60,
    top: [...freq].sort((a, b) => b[1] - a[1]).slice(0, 8),
  };
}

/** "12 sec" under a minute (at least 1 sec once there is a word), whole minutes after. */
export const duration = (sec: number) => sec <= 0 ? '0 sec' : sec < 60 ? `${Math.max(1, Math.round(sec))} sec` : `${Math.round(sec / 60)} min`;

