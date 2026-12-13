// Prompt library: the demo's prompts tool. Search, filters and filling are pure functions; the pipeline gives the filled prompt as a text file.
import { z } from 'zod';
import { PROMPTS, type Prompt } from '@/lib/prompts';
import { HIDDEN_CHARS } from '@/lib/content/schema';
import { tokRange } from '@/lib/tokens';
import { ToolError, type ToolDef } from '../types';

export const CATEGORIES = ['All', 'Loops', 'Coding', 'Data', 'Email', 'Study', 'Career', 'Work'] as const;
export const ROLES = [
  ['student', 'Students', 'Study, essays, research loops'],
  ['developer', 'Developers', 'Review, SQL, agent loops'],
  ['marketer', 'Marketers', 'Outreach and follow-ups'],
  ['manager', 'Managers', 'Meetings and summaries'],
] as const;
/** Variables that get a text box instead of a one-line field. */
export const BIG_VARS = new Set(['code', 'notes', 'text', 'diff', 'schema']);
const MAX_VALUE = 200_000;

/** The demo's keyword score: each query word scores 3 in the title, 2 in the tags or category, 1 in the body. 0 means no match. */
export function score(p: Prompt, q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const tags = (p.tags.join(' ') + ' ' + p.category).toLowerCase(), title = p.title.toLowerCase(), body = p.body.toLowerCase();
  let s = 0;
  for (const w of words) { if (title.includes(w)) s += 3; if (tags.includes(w)) s += 2; if (body.includes(w)) s += 1; }
  return s;
}

export type Filter = { q: string; category: string; role: string | null; starred: string[] | null };
/** Matching templates, best first; ties keep the library's order. */
/** The template the editor shows (Sebin, 2026-12-13): the selected one while it is in the visible list, else the first
 *  visible one, else none (the editor clears and Copy is disabled). Applies after a reload too, since the list is
 *  recomputed from the filters on every render. */
export function shownPrompt(selected: string | null, visible: readonly { id: string }[]): string | null {
  return selected && visible.some(p => p.id === selected) ? selected : visible[0]?.id ?? null;
}

export function search(f: Filter, list: readonly Prompt[] = PROMPTS): Prompt[] {
  return list.map((p, i) => ({ p, i, s: score(p, f.q) }))
    .filter(({ p, s }) => s > 0 && (f.category === 'All' || p.category === f.category) && (!f.role || p.role === f.role) && (!f.starred || f.starred.includes(p.id)))
    .sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.p);
}

/** Removes hidden and direction-changing characters from what the user typed, so the copied prompt holds only what is shown. */
export const cleanValue = (v: string) => v.replace(new RegExp(HIDDEN_CHARS.source, 'g'), '').trim();

export type Part = { text: string; hole?: string };
/** The template split into text and blanks; a filled blank carries its value, an empty one keeps {{name}} and is marked. */
export function fillParts(body: string, values: Record<string, string>): Part[] {
  const out: Part[] = [];
  let last = 0;
  for (const m of body.matchAll(/\{\{([a-z_][a-z0-9_]*)\}\}/g)) {
    if (m.index! > last) out.push({ text: body.slice(last, m.index) });
    const name = m[1]!, v = Object.hasOwn(values, name) ? cleanValue(values[name]!) : '';
    out.push(v ? { text: v } : { text: m[0], hole: name });
    last = m.index! + m[0].length;
  }
  if (last < body.length) out.push({ text: body.slice(last) });
  return out;
}
export const fill = (body: string, values: Record<string, string>) => fillParts(body, values).map(p => p.text).join('');

/** What the fit panel shows: the generic token estimate with its range, characters and words. */
export function fit(text: string) {
  const r = tokRange(text);
  return { ...r, chars: text.length, words: (text.match(/\S+/g) ?? []).length };
}

/** The demo's "How to run this loop" script for Claude Code (and the Codex line), reading the template's state file. */
export const loopScript = (stateFile: string) =>
  '# Claude Code, headless. Stops on STATUS: COMPLETE or BLOCKED, or after MAX runs.\nMAX=20   # same number as max_iterations\ni=0\n' +
  `until grep -qE "^STATUS: (COMPLETE|BLOCKED)" ${stateFile.split(' ')[0]} 2>/dev/null || [ $i -ge $MAX ]; do\n` +
  '  claude -p "$(cat LOOP.md)" --permission-mode acceptEdits --allowedTools "Bash(npm test)"\n  i=$((i+1))\ndone\n' +
  '# acceptEdits lets it edit files; list the commands it may run in --allowedTools.\n# Codex: codex exec --full-auto "$(cat LOOP.md)"';

export const Options = z.object({
  id: z.string().max(80),
  values: z.record(z.string().regex(/^[a-z_][a-z0-9_]*$/), z.string().max(MAX_VALUE)),
}).strict();
export type Options = z.infer<typeof Options>;

export const prompts: ToolDef<Options> = {
  id: 'prompts',
  engines: [],
  accepts: [],
  limits: { maxBytes: 1, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline(_ctx, _files, opts) {
    const o = Options.parse(opts);
    const p = PROMPTS.find(x => x.id === o.id);
    if (!p) throw new ToolError('That template is not in the library.');
    const parts = fillParts(p.body, o.values), text = parts.map(x => x.text).join(''), open = parts.filter(x => x.hole).length, f = fit(text);
    return {
      files: [{ name: `${p.id}-prompt.txt`, type: 'text/plain', bytes: new TextEncoder().encode(text) }],
      message: `About ${f.gen.toLocaleString('en')} tokens.` + (open ? ` ${open} blank${open === 1 ? '' : 's'} still to fill.` : ''),
      kind: open ? 'warn' : 'ok',
      stats: { tokens: f.gen, blanks: open },
    };
  },
};
