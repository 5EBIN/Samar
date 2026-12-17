// Font metrics for the slide maker's text layout (docs/slide-maker.md §7): advance widths and kerning pairs for the
// four self-hosted families, read from the @fontsource WOFF files with @pdf-lib/fontkit (build time only).
// `node scripts/font-metrics.mjs` writes engines/text-layout/metrics.json; `--check` fails if it is out of date.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const fontkit = require('@pdf-lib/fontkit');

export const FACES = [
  ['DM Sans', 'dm-sans', [400, 500, 700]],
  ['DM Serif Display', 'dm-serif-display', [400]],
  ['Space Grotesk', 'space-grotesk', [400, 500, 700]],
  ['IBM Plex Mono', 'ibm-plex-mono', [400, 500]],
];
// Printable ASCII plus Latin-1 letters and common punctuation; anything else is measured with the face's average.
const CHARS = [...Array.from({ length: 95 }, (_, i) => 32 + i), ...Array.from({ length: 0x17f - 0xa0 + 1 }, (_, i) => 0xa0 + i),
  0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20ac, 0x20b9].map(c => String.fromCodePoint(c));
const KERN = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).concat(['\u2019', '\u201d']);

function face(pkg, w) {
  const f = fontkit.create(fs.readFileSync(`node_modules/@fontsource/${pkg}/files/${pkg}-latin-${w}-normal.woff`));
  const s = 1000 / f.unitsPerEm, adv = {}, kern = {};
  // A subset file can map a character to a glyph it left out; such a character is skipped (measured with the average).
  const measure = t => { try { return f.layout(t).positions.reduce((a, p) => a + p.xAdvance, 0) * s; } catch { return null; } };
  for (const c of CHARS) { if (!f.hasGlyphForCodePoint(c.codePointAt(0))) continue; const v = measure(c); if (v != null && v > 0 || c === ' ') adv[c] = Math.round(v ?? 0); }
  for (const a of KERN) for (const b of KERN) {
    if (adv[a] == null || adv[b] == null) continue;
    const ab = measure(a + b); if (ab == null) continue;
    const k = Math.round(ab) - adv[a] - adv[b];
    if (k) kern[a + b] = k;
  }
  const vals = Object.values(adv);
  return { ascent: Math.round(f.ascent * s), descent: Math.round(f.descent * s), avg: Math.round(vals.reduce((t, v) => t + v, 0) / vals.length), adv, kern };
}

const out = { version: 1, unitsPerEm: 1000, faces: {} };
for (const [name, pkg, weights] of FACES) for (const w of weights) out.faces[`${name}/${w}`] = face(pkg, w);
const json = JSON.stringify(out) + '\n';
const file = 'engines/text-layout/metrics.json';
if (process.argv.includes('--check')) {
  if (fs.readFileSync(file, 'utf8') !== json) { console.error('font-metrics: metrics.json is out of date; run node scripts/font-metrics.mjs'); process.exit(1); }
  console.log('font-metrics: up to date');
} else { fs.writeFileSync(file, json); console.log(`font-metrics: ${Object.keys(out.faces).length} faces, ${(json.length / 1024).toFixed(1)} KB`); }
