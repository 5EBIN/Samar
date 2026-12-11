// Token counter: the demo's tokens tool. A generic estimate with its likely range (HANDOFF §6.2), words and characters.
// Exact counts for open models need their own tokenizer files, which are not in the project yet (DECISIONS 2026-12-11).
import { z } from 'zod';
import { tokRange } from '@/lib/tokens';
import { ToolError, type ToolDef } from '../types';

export const SAMPLE = 'You are a senior reviewer. Read the pull request below and list:\n1. Bugs, with file and line\n2. Security issues\n3. One suggestion to simplify\n\nKeep each point under 25 words.';
/** Longest text counted at once (about 50 MB of characters); the count is a single pass, so this only guards the tab. */
export const MAX_CHARS = 50_000_000;

export function count(text: string) {
  if (text.length > MAX_CHARS) throw new ToolError('That text is too long to count in this tab.');
  return { ...tokRange(text), words: (text.match(/\S+/g) ?? []).length, chars: text.length };
}

export const Options = z.object({ text: z.string() }).strict();
export type Options = z.infer<typeof Options>;

export const tokens: ToolDef<Options> = {
  id: 'tokens',
  engines: [],
  accepts: [],
  limits: { maxBytes: 1, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(_ctx, _files, opts) {
    const c = count(Options.parse(opts).text);
    return {
      files: [],
      message: `About ${c.gen.toLocaleString('en')} tokens (likely ${c.lo.toLocaleString('en')} to ${c.hi.toLocaleString('en')}${c.code ? ', counted as code' : ''}).`,
      stats: { tokens: c.gen, low: c.lo, high: c.hi, words: c.words, chars: c.chars },
    };
  },
};
