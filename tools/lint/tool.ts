// Prompt linter: the demo's nine rules. Plain pattern checks, so the same text always gets the same score.
import { z } from 'zod';
import { HIDDEN_CHARS } from '@/lib/content/schema';
import { ToolError, type ToolDef } from '../types';

export const MAX_CHARS = 100_000;
type Rule = { name: string; pass: string; fix: string; test: (t: string) => boolean };
const count = (t: string, re: RegExp) => (t.match(re) ?? []).length;

export const RULES: readonly Rule[] = [
  { name: 'Role', pass: 'Says who the model should be', fix: 'Start with “You are a …” to set expertise.',
    test: t => /\byou are\b|\bact as\b|\bas an? [a-z]+ (expert|engineer|editor|writer|reviewer)/i.test(t) },
  { name: 'Output format', pass: 'Names the shape of the answer', fix: 'Say the format: “Answer as 5 bullets” or “Return JSON”.',
    test: t => /\b(format|json|table|bullets?|list|markdown|csv|headings?|steps)\b/i.test(t) },
  { name: 'Length limit', pass: 'Sets a size', fix: 'Add a limit: “under 120 words”.',
    test: t => /\d+\s*(words?|bullets?|sentences?|items?|lines?|characters?|paragraphs?)|\b(under|max|at most|no more than)\b/i.test(t) },
  { name: 'Context', pass: 'Gives audience or background', fix: 'Add who it is for and why.',
    test: t => /\b(audience|for (a|an|my|our)|context|background|because|my goal)\b/i.test(t) },
  { name: 'Example', pass: 'Shows a sample', fix: 'One short example improves consistency.',
    test: t => /\b(example|e\.g\.|for instance|like this)\b/i.test(t) },
  { name: 'Specific words', pass: 'Avoids vague words', fix: 'Replace “good”, “stuff”, “etc.” with concrete criteria.',
    test: t => count(t, /\b(good|nice|something|stuff|etc|better|some things|interesting|amazing)\b/gi) < 2 },
  { name: 'One main task', pass: 'Does not stack many asks', fix: 'Split stacked asks into steps or separate prompts.',
    test: t => count(t, /\?/g) <= 2 && count(t, /\band also\b/gi) < 2 },
  { name: 'Calm tone', pass: 'No shouting', fix: 'Capitals and “!!!” rarely help; state the rule once.',
    test: t => !/[A-Z]{7,}|!!!/.test(t) },
  { name: 'Clean text', pass: 'No hidden characters', fix: 'Hidden characters can smuggle instructions; remove them.',
    test: t => !HIDDEN_CHARS.test(t) },
];

export const SAMPLE = 'Write something good about our new app for social media, make it interesting etc. Also make a few hashtags and also a short version??';

/** The rules look for English wording ("You are", "Answer as" and so on), so a prompt with letters but no Latin ones
 * always scores low; the page says so (real-world pass, 2026-12-13). */
export const notEnglish = (text: string) => /\p{L}/u.test(text) && !/\p{Script=Latin}/u.test(text);
export const NOT_ENGLISH = 'These checks look for English wording, so a prompt in another language scores low even when it is clear.';
export type Verdict = 'Strong' | 'Needs work' | 'Vague';
export function check(text: string) {
  if (text.length > MAX_CHARS) throw new ToolError(`That prompt is longer than ${MAX_CHARS.toLocaleString('en')} characters.`);
  const results = RULES.map(r => ({ rule: r, ok: r.test(text) }));
  const score = Math.round(results.filter(r => r.ok).length / RULES.length * 100);
  const verdict: Verdict = score >= 78 ? 'Strong' : score >= 45 ? 'Needs work' : 'Vague';
  return { score, verdict, results };
}

/** A fill-in structure that keeps the prompt's first sentence as the task. */
export function structure(text: string) {
  const task = text.replace(new RegExp(HIDDEN_CHARS.source, 'g'), '').trim().split(/[.?!\n]/)[0]!.trim() || '[one clear task]';
  return `You are a [role with expertise].\n\nTask: ${task}.\n\nContext: [audience, goal, background].\n\nConstraints:\n- [length, e.g. under 120 words]\n- [what to avoid]\n\nFormat: [bullets / table / JSON].\n\nExample: [one short sample].`;
}

export const Options = z.object({ text: z.string().max(MAX_CHARS) }).strict();
export type Options = z.infer<typeof Options>;

export const lint: ToolDef<Options> = {
  id: 'lint',
  engines: [],
  accepts: [],
  limits: { maxBytes: 1, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(_ctx, _files, opts) {
    const p = Options.safeParse(opts);
    if (!p.success) throw new ToolError(`That prompt is longer than ${MAX_CHARS.toLocaleString('en')} characters.`);
    if (!p.data.text.trim()) throw new ToolError('Paste a prompt to check.');
    const r = check(p.data.text);
    const fixes = r.results.filter(x => !x.ok).length;
    return {
      files: [],
      message: `Score ${r.score}/100: ${r.verdict.toLowerCase()}${fixes ? `, with ${fixes} thing${fixes === 1 ? '' : 's'} to fix` : ''}.`,
      kind: r.verdict === 'Strong' ? 'ok' : 'warn',
      stats: Object.fromEntries(r.results.map(x => [x.rule.name, x.ok ? 1 : 0])),
    };
  },
};
