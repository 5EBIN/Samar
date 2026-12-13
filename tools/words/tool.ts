// Word and character counter. Words and sentences come from Intl.Segmenter, so Arabic, Hindi, Chinese and Thai
// are counted by the browser's own rules; characters are what a reader sees (grapheme clusters).
import { z } from 'zod';
import { checkInput, type ToolDef, type ToolResult } from '../types';

export const SAMPLE = "Statement of purpose. I want to study computer engineering because building tools that run on people's own devices taught me how much privacy matters. In my last project, every file stayed in the browser.\n\nThis paragraph is a sample. Paste your essay, post or cover letter to check its length.";
export const MAX_BYTES = 20 * 1024 * 1024;
export { countText, duration, READ_WPM, SPEAK_WPM, type Counts } from './count';
/** Text up to this length is counted on the page as you type; longer text is counted in the worker. */
export const SYNC_CHARS = 50_000;

const Options = z.object({ text: z.string().max(MAX_BYTES).optional() }).strict();
type Options = z.infer<typeof Options>;

export const words: ToolDef<Options> = {
  id: 'words',
  engines: ['textcount'],
  accepts: ['text/', '.txt', '.md', '.markdown'],
  limits: { maxBytes: MAX_BYTES, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const c = await ctx.run('textcount', { op: 'count', text: files[0] ? new TextDecoder().decode(files[0].bytes) : (o.text ?? '') });
    const bytes = new TextEncoder().encode(JSON.stringify(c, null, 2));
    return {
      files: [{ name: 'counts.json', type: 'application/json', bytes }],
      message: `${c.words.toLocaleString('en')} words, ${c.chars.toLocaleString('en')} characters.`,
      stats: { words: c.words, chars: c.chars, sentences: c.sentences, paragraphs: c.paragraphs },
    };
  },
};
