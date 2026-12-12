// The matching itself, shared by the page's worker and the pipeline. No DOM, no imports.
export const MAX_MATCHES = 500;
export const FLAGS = ['g', 'i', 'm', 's', 'u'] as const;
export type Match = { i: number; v: string; g: (string | null)[]; n?: Record<string, string | null> };
export type MatchResult = { o: Match[]; more: boolean } | { err: string };

/** All matches (or the first, without g), up to MAX_MATCHES. Empty matches step past one character (one code point with u). */
export function findMatches(p: string, f: string, t: string): MatchResult {
  let re: RegExp;
  try { re = new RegExp(p, [...new Set(f.replace(/[^imsu]/g, ''))].join('') + 'g'); } catch (x) { return { err: x instanceof Error ? x.message : String(x) }; }
  const all = f.includes('g'), o: Match[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    if (o.length === MAX_MATCHES) return { o, more: true };
    o.push({ i: m.index, v: m[0], g: m.slice(1).map(x => x ?? null), ...(m.groups ? { n: Object.fromEntries(Object.entries(m.groups).map(([k, v]) => [k, v ?? null])) } : {}) });
    if (!all) break;
    if (m[0] === '') re.lastIndex += re.unicode && (t.codePointAt(m.index) ?? 0) > 0xffff ? 2 : 1;
  }
  return { o, more: false };
}
