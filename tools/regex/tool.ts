// Regex tester (the demo's tool): live matches and groups. Matching runs in a worker with a one-second limit, so a
// runaway pattern can't freeze the page. Without g only the first match is shown (the demo always added g).
import { z } from 'zod';
import { findMatches, FLAGS, MAX_MATCHES, type MatchResult } from './match';
import { checkInput, ToolError, type ToolDef, type ToolResult } from '../types';

export const TIME_LIMIT_MS = 1000;
export const MAX_TEXT = 5 * 1048576;
export const TIMEOUT = 'Stopped after 1 second: this pattern backtracks too much on this text.';
export const SAMPLE_P = '(\\w+)@([\\w.-]+)';
export const SAMPLE_T = 'Contact: aisha@example.com, omar@mail.example.ae\nNo email on this line.';

/** In a browser: a fresh worker, terminated after the time limit. Elsewhere (tests, Node): inline. */
export function runRegex(p: string, f: string, t: string, ms = TIME_LIMIT_MS): { done: Promise<MatchResult>; cancel(): void } {
  if (typeof Worker === 'undefined') return { done: Promise.resolve(findMatches(p, f, t)), cancel() {} };
  const w = new Worker(new URL('./regex.worker.ts', import.meta.url), { type: 'module', name: 'localkit-regex' });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = new Promise<MatchResult>(ok => {
    timer = setTimeout(() => { w.terminate(); ok({ err: TIMEOUT }); }, ms);
    w.onmessage = (e: MessageEvent<MatchResult>) => { clearTimeout(timer); w.terminate(); ok(e.data); };
    w.onerror = e => { e.preventDefault(); clearTimeout(timer); w.terminate(); ok({ err: 'The pattern could not be run.' }); };
    w.postMessage({ p, f, t });
  });
  return { done, cancel() { clearTimeout(timer); w.terminate(); } };
}

export const Options = z.object({
  pattern: z.string().max(10_000),
  flags: z.string().regex(/^[gimsu]*$/, 'Flags can be g, i, m, s and u.').default('gi'),
  text: z.string().max(MAX_TEXT).optional(),
}).strict();
export type Options = z.input<typeof Options>;

export const regex: ToolDef<Options> = {
  id: 'regex',
  engines: [],
  accepts: ['text/', '.txt', '.md', '.csv', '.json', '.log'],
  limits: { maxBytes: MAX_TEXT, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(_ctx, files, opts): Promise<ToolResult> {
    checkInput(this, files);
    const o = Options.parse(opts);
    const text = files[0] ? new TextDecoder().decode(files[0].bytes) : (o.text ?? '');
    const r = await runRegex(o.pattern, o.flags, text).done;
    if ('err' in r) throw new ToolError(r.err);
    return {
      files: [{ name: 'matches.json', type: 'application/json', bytes: new TextEncoder().encode(JSON.stringify(r.o, null, 2)) }],
      message: `${r.o.length}${r.more ? '+' : ''} matches.`,
      kind: r.more ? 'warn' : 'ok',
      stats: { matches: r.o.length },
    };
  },
};
export { FLAGS, MAX_MATCHES };
