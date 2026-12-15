// The motion layer (Sebin, 2026-12-13, group 6): CSS only, on load, off under prefers-reduced-motion, one hero
// motion per family, exported pages script-free.
import { describe, expect, it } from 'vitest';
import { build, content, exportDoc, page } from '@/engines/sitegen/gen';
import { ENTRANCE_MS, HERO, motionCss, STILL, type MotionKey } from '@/engines/sitegen/motion';
import { FAMILY_IDS } from '@/engines/sitegen/recipes';
import { DEFAULTS, generate } from '@/tools/uigen/tool';

const KEYS: MotionKey[] = ['clean', ...FAMILY_IDS];
const OPEN = '@media (prefers-reduced-motion:no-preference){';
/** The text inside the reduced-motion block, and what is outside it. */
function split(css: string) {
  const i = css.indexOf(OPEN);
  let d = 0, j = i + OPEN.length - 1;
  for (; j < css.length; j++) { if (css[j] === '{') d++; else if (css[j] === '}' && --d === 0) break; }
  return { inside: css.slice(i + OPEN.length, j), outside: css.slice(0, i) + css.slice(j + 1) };
}
const ms = (t: string) => (t.endsWith('ms') ? +t.slice(0, -2) : +t.slice(0, -1) * 1000);
/** Every keyframes block: name → body. */
const frames = (css: string) => Object.fromEntries([...css.matchAll(/@keyframes ([\w-]+)\{((?:[^{}]*\{[^{}]*\})*)\}/g)].map(m => [m[1]!, m[2]!]));
/** Every animation in `animation:` shorthands: name, duration, delay, count. */
const anims = (css: string) => [...css.matchAll(/animation:([^;}]+)/g)].flatMap(m => m[1]!.split(',').map(a => {
  const w = a.trim().split(/\s+/), times = w.filter(x => /^[\d.]+m?s$/.test(x));
  return { name: w[0]!, dur: ms(times[0] ?? '0s'), delay: ms(times[1] ?? '0s'), count: w.find(x => x === 'infinite' || /^\d+$/.test(x)) ?? '1' };
}));

describe('motion layer', () => {
  it('every family has its own hero motion; all of it is off under prefers-reduced-motion', () => {
    expect(Object.keys(HERO).sort()).toEqual([...KEYS].sort());
    const names = FAMILY_IDS.map(k => HERO[k].name);
    expect(new Set(names).size).toBe(FAMILY_IDS.length);
    for (const k of KEYS) {
      const { inside, outside } = split(motionCss(k));
      expect(inside, k).toContain('@keyframes lk-in');
      // Outside the block: only the focus ring. No animation, transition or keyframes for anyone who asked for less motion.
      expect(outside, k).not.toMatch(/animation|transition|@keyframes|transform/);
      expect(outside, k).toContain(':focus-visible');
    }
  });
  it('on load, never on scroll: no scroll timelines or view timelines, and no script', () => {
    for (const k of KEYS) expect(motionCss(k), k).not.toMatch(/animation-timeline|view-timeline|scroll-timeline|view\(|scroll\(|<script|javascript:/);
  });
  it(`content is fully there within ${ENTRANCE_MS} ms: every animation that fades runs short; long or repeating ones never fade`, () => {
    for (const k of KEYS) {
      const css = split(motionCss(k)).inside, f = frames(css);
      const delays = [...css.matchAll(/animation-delay:([\d.]+m?s)/g)].map(m => ms(m[1]!));
      for (const a of anims(css)) {
        const fades = /opacity/.test(f[a.name] ?? '');
        if (fades) expect(a.dur + Math.max(a.delay, ...delays.filter(() => a.name === 'lk-in')), `${k} ${a.name}`).toBeLessThanOrEqual(ENTRANCE_MS);
        if (a.count === 'infinite' || a.dur > 1000) expect(fades, `${k} ${a.name} is long and must not fade`).toBe(false);
      }
    }
  });
  it('no keyframe scales anything up or tilts it, so nothing pokes past the page edge on a phone', () => {
    for (const k of KEYS) for (const [n, body] of Object.entries(frames(motionCss(k)))) {
      for (const m of body.matchAll(/scale\(([\d.]+)\)/g)) expect(+m[1]!, `${k} ${n}`).toBeLessThanOrEqual(1);
      for (const m of body.matchAll(/rotate\((-?[\d.]+)deg\)/g)) expect(Math.abs(+m[1]!), `${k} ${n}`).toBeLessThanOrEqual(1);
      expect(body, `${k} ${n}`).not.toMatch(/translateX|width|margin|left:|right:/);
      // Only properties that don't move the layout, so the page never shifts or re-wraps while it moves.
      for (const m of body.matchAll(/([a-z-]+):/g)) expect(['opacity', 'transform', 'filter', 'clip-path', 'border-radius'], `${k} ${n}: ${m[1]}`).toContain(m[1]);
    }
  });
  it('hover only where the device can hover; press states on both buttons', () => {
    const css = motionCss('minimal');
    expect(css).toMatch(/@media \(hover:hover\)\{\.pg \.b1:hover/);
    expect(css).toContain('.pg .b1:active,.pg .b2:active{transform:translateY(1px) scale(.98)}');
    expect(css.replace(/@media \(hover:hover\)\{(?:[^{}]*\{[^{}]*\})*\}/, '')).not.toMatch(/:hover/);
  });
  it('the page carries its family\'s motion, the export stays script-free, and a captured frame is still', () => {
    const g = generate({ ...DEFAULTS, type: 'gym', style: 'auto' });
    const p = g.results[0]!.page;
    expect([g.family, p.motion]).toEqual(['bold', 'bold']);
    expect(p.css).toContain(HERO.bold.css);
    const doc = exportDoc(g.content, p);
    expect(doc).toContain(OPEN);
    expect(doc).not.toMatch(/<script|\son[a-z]+=|javascript:/i);
    expect(STILL).toBe('.pg,.pg *{animation:none!important;transition:none!important}');
    // Without a family (old callers), the plain rise.
    const c = content({ name: 'A', tag: 'B', sub: '', features: 'X: x\nY: y\nZ: z', goal: 'lead' });
    expect(page(c, build('clean', c, 7)[0]!, 'clean', 250, false, null).motion).toBe('clean');
  });
});

describe('motion layer: which rule wins', () => {
  it('a family\'s hero rule outranks the generic entrance and the stagger, for every hero layout', () => {
    // Specificity as [ids, classes, types]; :where adds nothing.
    const spec = (sel: string) => { const t = sel.replace(/:where\([^)]*\)/g, ''); return [0, (t.match(/\.[\w-]+|:(?!where)[\w-]+/g) ?? []).length, (t.match(/(^|[\s>])[a-z]+\d?/g) ?? []).length]; };
    const gt = (a: number[], b: number[]) => a[1]! > b[1]! || (a[1] === b[1] && a[2]! > b[2]!);
    const css = motionCss('elegant-dark');
    const generic = css.match(/(\.pg :where\([^{]+\))\{animation:lk-in/)![1]!, stag = css.match(/(\.pg \.hero>:where\(:nth-child\(2\)\))\{/)![1]!;
    for (const k of FAMILY_IDS) for (const m of HERO[k].css.matchAll(/(?:^|\})(\.pg [^{@]+)\{animation:/g)) {
      expect(gt(spec(m[1]!), spec(generic)), `${k}: ${m[1]}`).toBe(true);
      expect(gt(spec(m[1]!), spec(stag)), `${k}: ${m[1]}`).toBe(true);
    }
  });
});
