// Drop-to-replace (round 12 part 4). The landing page generator marks picture boxes only in its preview; with no
// picture dropped, every page it makes and exports stays byte-identical to the pages made without marks.
import { describe, expect, it } from 'vitest';
import { fpText } from '@/engines/sitegen/compose';
import { exportDoc } from '@/engines/sitegen/gen';
import { generate } from '@/engines/sitegen/landing';
import { stripSlots, swapPictures } from '@/engines/sitegen/slots';
import { h, toHtml, type VNode } from '@/engines/sitegen/vdom';
import { nextSeed, seenWith } from '@/tools/uigen/tool';
import { cropTo, slotFileError, slotSize, TOO_BIG, WRONG_TYPE } from '@/tools/slots';
import { CAFE, CLINIC } from '../../fixtures/uigen-full-briefs';

type B = typeof CLINIC;
// The contact sheet's recipe (scripts/sheet/dump.sheet.ts): six options, then More options once.
function sheet(b: B, slots: boolean) {
  const g1 = generate(b.opts, b.extra, undefined, undefined, undefined, slots);
  const g2 = generate({ ...b.opts, seed: nextSeed(b.opts.seed) }, b.extra, null, seenWith(new Set(), g1), undefined, slots);
  return { content: g1.content, results: [...g1.results, ...g2.results] };
}
const has = (n: unknown, f: (v: VNode) => boolean): boolean => {
  if (Array.isArray(n)) return n.some(x => has(x, f));
  if (!n || typeof n !== 'object') return false;
  const v = n as VNode;
  return f(v) || v.children.some(x => has(x, f));
};
const slotsIn = (n: unknown) => { const s = new Set<string>(); has(n, v => { const x = v.attrs['data-slot']; if (typeof x === 'string') s.add(x); return false; }); return s; };

describe('landing generator: marks change nothing when no picture is dropped', () => {
  for (const [name, b] of [['clinic', CLINIC], ['cafe', CAFE]] as const) {
    it(`${name}: 12 pages, same fingerprints, order and exported bytes`, () => {
      const plain = sheet(b, false), marked = sheet(b, true);
      expect(plain.results).toHaveLength(12);
      expect(marked.results.map(r => fpText(r.fp, r.order))).toEqual(plain.results.map(r => fpText(r.fp, r.order)));
      marked.results.forEach((r, i) => {
        const shown = { ...r.page, tree: swapPictures(r.page.tree, {}, marked.content.name) };
        expect(exportDoc(marked.content, shown)).toBe(exportDoc(plain.content, plain.results[i]!.page));
      });
      expect(plain.results.some(r => slotsIn(r.page.tree).size)).toBe(false);
      expect(marked.results.some(r => slotsIn(r.page.tree).size)).toBe(true);
    });
  }
  it('only split and artwork heroes, and the photo band, get a target; gallery photos are marked', () => {
    for (const b of [CLINIC, CAFE]) for (const r of sheet(b, true).results) {
      const s = slotsIn(r.page.tree);
      if (s.has('hero')) expect(['split', 'art', 'band'].some(k => JSON.stringify(r.fp).includes(k)) || has(r.page.tree, v => v.tag === 'img' && v.attrs['data-slot'] === 'hero')).toBe(true);
      for (const k of s) expect(k).toMatch(/^(?:hero|gallery-\d{1,2})$/);
    }
  });
});

describe('marks never reach an export', () => {
  const t = h('div', {}, h('img', { class: 'im', src: 'images/a.png', alt: 'x', width: 4, height: 3, 'data-slot': 'hero' }), h('img', { class: 'ph', src: 'images/b.png', alt: 'y', width: 2, height: 2, 'data-slot': 'gallery-0' }));
  it('toHtml drops data-slot', () => expect(toHtml(t)).not.toContain('data-slot'));
  it('stripSlots drops data-slot', () => expect(slotsIn(stripSlots(t)).size).toBe(0));
});

describe('swapPictures', () => {
  const art = h('div', { class: 'hero' }, h('div', { class: 'art', 'aria-hidden': 'true', 'data-slot': 'hero' }, h('svg', { viewBox: '0 0 4 3' })), h('img', { class: 'ph', src: 'images/b.png', alt: 'y', width: 2, height: 2, 'data-slot': 'gallery-0' }), h('img', { class: 'ph', src: 'images/c.png', alt: 'z', width: 2, height: 2, 'data-slot': 'gallery-1' }));
  it('returns the same tree when nothing was dropped', () => expect(swapPictures(art, {}, 'Café')).toBe(art));
  it('puts a dropped hero in as a plain picture in the same box', () => {
    const out = swapPictures(art, { hero: { src: 'data:image/webp;base64,AA', w: 1600, h: 900 } }, 'Café');
    const html = toHtml(out);
    expect(html).toContain('<img class="im" src="data:image/webp;base64,AA" alt="Café" width="1600" height="900"');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('class="art"');
    expect(html).toContain('src="images/b.png"');
  });
  it('changes one gallery photo and keeps its class and text', () => {
    const html = toHtml(swapPictures(art, { 'gallery-1': { src: 'data:image/jpeg;base64,BB', w: 1200, h: 900 } }, 'Café'));
    expect(html).toContain('<img class="ph" src="data:image/jpeg;base64,BB" alt="z" width="1200" height="900"');
    expect(html).toContain('src="images/b.png"');
  });
  it('ignores product boxes (their picture belongs to the row)', () => {
    const t = h('div', {}, h('img', { class: 'ip', src: 'p.png', alt: 'p', width: 1, height: 1, 'data-slot': 'item-0' }));
    expect(swapPictures(t, { 'item-0': { src: 'x', w: 1, h: 1 } }, 'n')).toBe(t);
  });
});

describe('cropping and file checks', () => {
  it('crops a wide picture to a tall box around the focus point', () => {
    expect(cropTo(1000, 500, 1, 0.5, 0.5)).toEqual({ sx: 250, sy: 0, sw: 500, sh: 500 });
    expect(cropTo(1000, 500, 1, 0, 0.5)).toEqual({ sx: 0, sy: 0, sw: 500, sh: 500 });
    expect(cropTo(1000, 500, 1, 1, 0.5)).toEqual({ sx: 500, sy: 0, sw: 500, sh: 500 });
  });
  it('crops a tall picture to a wide box', () => expect(cropTo(400, 800, 2, 0.5, 0.25)).toEqual({ sx: 0, sy: 100, sw: 400, sh: 200 }));
  it('keeps the whole picture for a bad ratio', () => expect(cropTo(10, 20, 0)).toEqual({ sx: 0, sy: 0, sw: 10, sh: 20 }));
  it('sizes a hero at 1600 on its long side', () => { expect(slotSize('hero', 16 / 9)).toEqual({ w: 1600, h: 900 }); expect(slotSize('gallery-0', 0.75)).toEqual({ w: 900, h: 1200 }); });
  it('names the wrong file type and the 4 MB limit', () => {
    expect(slotFileError({ type: 'application/pdf', size: 10 })).toBe(WRONG_TYPE);
    expect(slotFileError({ type: 'image/png', size: 4 * 1024 * 1024 + 1 })).toBe(TOO_BIG);
    expect(slotFileError({ type: 'image/webp', size: 4 * 1024 * 1024 })).toBeNull();
  });
});
