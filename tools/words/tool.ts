// Word and character counter. Words and sentences come from Intl.Segmenter, so Arabic, Hindi, Chinese and Thai
// are counted by the browser's own rules; characters are what a reader sees (grapheme clusters).
import { z } from 'zod';
import { STOP } from '../ats/tool';
import { checkInput, type ToolDef, type ToolResult } from '../types';

export const SAMPLE = "Statement of purpose. I want to study computer engineering because building tools that run on people's own devices taught me how much privacy matters. In my last project, every file stayed in the browser.\n\nThis paragraph is a sample. Paste your essay, post or cover letter to check its length.";
export const READ_WPM = 238;
export const SPEAK_WPM = 140;
export const MAX_BYTES = 20 * 1024 * 1024;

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

const Options = z.object({ text: z.string().max(MAX_BYTES).optional() }).strict();
type Options = z.infer<typeof Options>;

export const words: ToolDef<Options> = {
  id: 'words',
  engines: [],
  accepts: ['text/', '.txt', '.md', '.markdown'],
  limits: { maxBytes: MAX_BYTES, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const c = countText(files[0] ? new TextDecoder().decode(files[0].bytes) : (o.text ?? ''));
    const bytes = new TextEncoder().encode(JSON.stringify(c, null, 2));
    return {
      files: [{ name: 'counts.json', type: 'application/json', bytes }],
      message: `${c.words.toLocaleString('en')} words, ${c.chars.toLocaleString('en')} characters.`,
      stats: { words: c.words, chars: c.chars, sentences: c.sentences, paragraphs: c.paragraphs },
    };
  },
};
