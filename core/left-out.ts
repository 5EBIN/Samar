/** Splits dropped files into those a tool takes and those it leaves out, with a message naming the ones left out.
 * A drag and drop ignores the file picker's type filter, so a tool that only quietly skipped a wrong file left the
 * person wondering where it went (found in the real-world test pass, 2026-12-13). */
export function leftOut(files: File[], takes: (f: File) => boolean, kind: string): { keep: File[]; message: string | null } {
  const keep = files.filter(takes), left = files.filter(f => !takes(f));
  if (!left.length) return { keep, message: null };
  const names = left.length > 3 ? `${left.slice(0, 3).map(f => f.name).join(', ')} and ${left.length - 3} more` : left.length === 1 ? left[0]!.name : `${left.slice(0, -1).map(f => f.name).join(', ')} and ${left.at(-1)!.name}`;
  return { keep, message: left.length === 1 ? `${names} is not ${kind}, so it was left out.` : `${names} are not ${kind}, so they were left out.` };
}
