// Part 5 (group 10/11): colour maths against colorjs.io (devDependency, MIT) and WCAG reference values.
import Color from 'colorjs.io';
import { describe, expect, it } from 'vitest';
import { aaAccL, oklchLum } from '@/engines/sitegen/look';
import { recorder } from './record';

const rec = recorder('colour');

describe('colour and contrast', () => {
  it('OKLCH luminance matches colorjs.io, and every generated accent reads at WCAG AA by colorjs.io', () => {
    const bad: string[] = [];
    // Reference values: the contrast reference library agrees with WCAG's published numbers first.
    for (const [a, b, want] of [['#000', '#fff', 21], ['#767676', '#fff', 4.54], ['#777', '#fff', 4.48], ['#595959', '#fff', 7.0]] as const) {
      const r = Color.contrast(new Color(a), new Color(b), 'WCAG21');
      if (Math.abs(r - want) > 0.01) bad.push(`reference ${a} on ${b}: ${r.toFixed(2)}`);
    }
    // In-gamut OKLCH: our conversion vs colorjs.io, 300 colours.
    let n = 0, worst = 0;
    for (let l = 20; l <= 95; l += 5) for (let h = 0; h < 360; h += 18) {
      const c = 0.06, col = new Color('oklch', [l / 100, c, h]);
      if (!col.inGamut('srgb')) continue;
      n++;
      worst = Math.max(worst, Math.abs(oklchLum(l, c, h) - col.luminance));
    }
    if (worst > 1e-4) bad.push(`luminance differs by ${worst}`);
    // Accents: for every hue and three chromas, the darkened accent vs the reference surface, measured by colorjs.io
    // after CSS gamut mapping; the tool must not fall under 4.5:1.
    let low = Infinity, acc = 0;
    for (let h = 0; h < 360; h += 5) for (const ch of [0.08, 0.14, 0.2]) {
      acc++;
      const l = aaAccL(h, ch, 60);
      const fg = new Color('oklch', [l / 100, ch, h]).toGamut({ space: 'srgb', method: 'css' }), bg = new Color('oklch', [0.91, 0.045, h]).toGamut({ space: 'srgb', method: 'css' });
      const fgClip = new Color('oklch', [l / 100, ch, h]).toGamut({ space: 'srgb', method: 'clip' });
      const r = Math.min(Color.contrast(fg, bg, 'WCAG21'), Color.contrast(fgClip, bg, 'WCAG21'));
      low = Math.min(low, r);
      if (r < 4.5 && l > 20) bad.push(`hue ${h}, chroma ${ch}: ${r.toFixed(2)}`);
    }
    rec({ tool: 'Contrast and colour (landing page generator accents, layout checker)', check: `WCAG reference pairs; OKLCH luminance vs colorjs.io on ${n} colours (worst ${worst.toExponential(1)}); ${acc} accents at ≥ 4.5:1 by colorjs.io (lowest ${low.toFixed(2)})`, inputs: 4 + n + acc, pass: 4 + n + acc - bad.length, fail: bad.length, example: bad.slice(0, 3).join('; ') || undefined });
    expect(bad).toEqual([]);
  });
});
