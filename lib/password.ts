// Rough password strength, as the demo measured it: length × log2 of the character sets used.
// It does not know common passwords, so it is shown as a guide only.
export function pwBits(p: string): number {
  const sets = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/].reduce((s, r, i) => s + (r.test(p) ? [26, 26, 10, 32][i]! : 0), 0);
  return Math.round([...p].length * Math.log2(sets || 1));
}
export const strength = (bits: number) => bits >= 72 ? { tone: 'ok' as const, word: 'Strong' } : bits >= 45 ? { tone: 'warn' as const, word: 'Fair' } : { tone: 'bad' as const, word: 'Weak' };
