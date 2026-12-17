import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { balanceTitle, breakLines, fitToBox, place, splitBlocks, textWidth, type Role } from '@/engines/text-layout/layout';

const FACE = 'DM Sans/400' as const;
const PARA = 'Same-day appointments, parking at the door and reminders by text mean our patients come back, and they bring their families with them.';

// Brute force over every way to break n words, for checking the dynamic programmes.
function allBreaks(n: number): number[][] {
  const out: number[][] = [];
  for (let m = 0; m < 1 << (n - 1); m++) { const cuts = [0]; for (let i = 1; i < n; i++) if (m & (1 << (i - 1))) cuts.push(i); cuts.push(n); out.push(cuts); }
  return out;
}
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

describe('text-layout', () => {
  it('metrics.json matches the self-hosted fonts', () => {
    expect(execFileSync('node', ['scripts/font-metrics.mjs', '--check'], { encoding: 'utf8' })).toContain('up to date');
  });

  it('measures with the font\'s kerning', () => {
    expect(textWidth('AV', FACE, 100)).toBeLessThan(textWidth('A', FACE, 100) + textWidth('V', FACE, 100));
    expect(textWidth('abc', FACE, 20)).toBeCloseTo(textWidth('abc', FACE, 10) * 2, 6);
  });

  it('Knuth–Plass: every line fits, nothing is lost, and the cost equals brute force', () => {
    for (let t = 0; t < 30; t++) {
      const n = 3 + Math.floor(rnd() * 8), text = PARA.split(' ').slice(0, n).join(' '), w = 200 + rnd() * 260, size = 20;
      const lines = breakLines(text, FACE, size, w);
      expect(lines.map(l => l.text).join(' ')).toBe(text);
      for (const l of lines) if (l.text.includes(' ')) expect(l.width).toBeLessThanOrEqual(w + 1e-6);
      const ws = text.split(' ').map(x => textWidth(x, FACE, size)), sp = textWidth(' ', FACE, size);
      const costOf = (cuts: number[]) => {
        let c = 0;
        for (let k = 0; k + 1 < cuts.length; k++) {
          const len = ws.slice(cuts[k], cuts[k + 1]).reduce((a, b) => a + b, 0) + sp * (cuts[k + 1] - cuts[k] - 1);
          if (len > w + 1e-6 && cuts[k + 1] - cuts[k] > 1) return Infinity;
          if (k + 2 < cuts.length) c += (w - len) ** 2; else if (cuts[k + 1] - cuts[k] === 1 && ws.length > 1) c += (w * 0.5) ** 2;
        }
        return c;
      };
      const best = Math.min(...allBreaks(ws.length).map(costOf));
      let at = 0; const cuts = [0]; for (const l of lines) { at += l.text.split(' ').length; cuts.push(at); }
      expect(costOf(cuts)).toBeCloseTo(best, 3);
    }
  });

  it('a word wider than the box is broken into pieces that fit, with nothing lost', () => {
    const lines = breakLines('Pneumonoultramicroscopicsilicovolcanoconiosis', FACE, 40, 200);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map(l => l.text).join('')).toBe('Pneumonoultramicroscopicsilicovolcanoconiosis');
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(200);
  });

  it('balanced titles keep the line count, even out the lines and avoid a one-word last line', () => {
    for (const t of ['Why our patients keep coming back every single year', 'Clinic A versus clinic B on waiting times', 'How to book an appointment in three easy steps today']) {
      const ragged = breakLines(t, 'DM Serif Display/400', 48, 600), bal = balanceTitle(t, 'DM Serif Display/400', 48, 600);
      expect(bal.length).toBe(ragged.length);
      const spread = (ls: { width: number }[]) => Math.max(...ls.map(l => l.width)) - Math.min(...ls.map(l => l.width));
      expect(spread(bal)).toBeLessThanOrEqual(spread(ragged) + 1e-6);
      if (bal.length > 1) expect(bal.at(-1)!.text.split(' ').length).toBeGreaterThan(1);
    }
  });

  const BODY: Role = { face: FACE, scale: [16, 18, 20, 24, 28, 32], minSize: 18, lineHeight: 1.3, paragraphGap: 0.6 };
  it('fit to box is monotonic: more text never gives a larger font', () => {
    const box = { width: 600, height: 300 };
    let prev = Infinity;
    for (let n = 1; n <= 12; n++) {
      const f = fitToBox(Array.from({ length: n }, () => PARA.slice(0, 60)), BODY, box);
      expect(f.size).toBeLessThanOrEqual(prev);
      expect(f.size).toBeGreaterThanOrEqual(BODY.minSize);
      prev = f.size;
    }
  });

  it('the slide split equals brute force on small inputs', () => {
    for (let t = 0; t < 40; t++) {
      const n = 2 + Math.floor(rnd() * 8), hs = Array.from({ length: n }, () => 20 + rnd() * 120), H = 200, isList = rnd() < 0.5;
      const pen = isList ? H ** 2 : 0;
      const costOf = (cuts: number[]) => {
        let c = 0;
        for (let k = 0; k + 1 < cuts.length; k++) {
          const h = hs.slice(cuts[k], cuts[k + 1]).reduce((a, b) => a + b, 0);
          if (h > H + 1e-6 && cuts[k + 1] - cuts[k] > 1) return Infinity;
          c += Math.max(0, H - h) ** 2 + (cuts[k + 1] - cuts[k] === 1 && n > 1 ? pen : 0);
        }
        return c;
      };
      const parts = splitBlocks(hs, H, { isList });
      expect(parts[0][0]).toBe(0); expect(parts.at(-1)![1]).toBe(n);
      expect(costOf([0, ...parts.map(p => p[1])])).toBeCloseTo(Math.min(...allBreaks(n).map(costOf)), 3);
    }
  });

  it('overflow: font shrinks to the minimum, then the content splits; no part is over-full', () => {
    const box = { width: 600, height: 300 }, paras = Array.from({ length: 20 }, (_, i) => `Item ${i + 1}: ${PARA}`);
    const one = place(paras.slice(0, 2), BODY, box);
    expect(one.parts).toHaveLength(1);
    const many = place(paras, BODY, box, { isList: true });
    expect(many.parts.length).toBeGreaterThan(1);
    expect(many.parts.flatMap(p => p.paras)).toEqual(paras);
    for (const p of many.parts) expect(p.fit.fits || p.paras.length === 1).toBe(true);
  });
});
