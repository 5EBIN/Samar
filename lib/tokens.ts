// Generic token estimate, as in the demo. base ≈ an o200k-style count (chars ÷ 4).
// Closed models measured 1.0×–1.59× (English) / 1.70× (code) of o200k. Generic = the geometric midpoint
// (√1.59 ≈ 1.26 prose, √1.70 ≈ 1.30 code), so most closed models land within about −21%…+26% of it.
export const tokBase = (s: string) => Math.ceil(s.length / 4);
export const looksCode = (s: string) => (s.match(/[{}();=<>[\]]/g) ?? []).length / Math.max(1, s.length) > 0.04;
export function tokRange(s: string) {
  const b = tokBase(s), code = looksCode(s), hi = code ? 1.7 : 1.59;
  return { gen: Math.round(b * Math.sqrt(hi)), lo: b, hi: Math.round(b * hi), code };
}
export const tok = (s: string) => tokRange(s).gen;
