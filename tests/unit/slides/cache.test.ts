import crypto from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MemoryLru, TwoLevelCache, type Store } from '@/engines/cache/lru';
import { buildTree, diffTrees } from '@/engines/cache/merkle';
import { canonical, sha256Hex } from '@/engines/cache/sha256';
import { layoutDeck, makeLook, type SlideLayout } from '@/tools/slides/deck';
import { printHtml } from '@/tools/slides/print-html';
import { parseMarkdown, typedSlides } from '@/tools/slides/outline';

const DOC = fs.readFileSync('docs/slide-maker.md', 'utf8');
const OUTLINE = /## 4\. Outline format[\s\S]*?```\n([\s\S]*?)```/.exec(DOC)![1]! + '\n---\n## Part two\n- one\n- two\n';
const slides = typedSlides(parseMarkdown(OUTLINE));
const look = makeLook('minimal', { seed: 't' });
const noIndex = (l: SlideLayout) => ({ ...l, index: 0 });

function mapStore<V>(fail = false): Store<V> & { m: Map<string, V> } {
  const m = new Map<string, V>();
  const chk = () => { if (fail) throw new Error('no IndexedDB'); };
  return { m, async get(k) { chk(); return m.get(k); }, async set(k, v) { chk(); m.set(k, v); }, async trim() { chk(); } };
}

describe('engines/cache', () => {
  it('sha256 matches node:crypto, padding edges included', () => {
    for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 200, 1000]) {
      const b = crypto.randomBytes(n);
      expect(sha256Hex(new Uint8Array(b))).toBe(crypto.createHash('sha256').update(b).digest('hex'));
    }
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('canonical JSON ignores key order', () => {
    expect(canonical({ b: 1, a: [{ y: 2, x: 1 }] })).toBe(canonical({ a: [{ x: 1, y: 2 }], b: 1 }));
  });
  it('Merkle diff names only the changed slide', () => {
    const leaves = Array.from({ length: 40 }, (_, i) => ({ hash: sha256Hex(String(i)), group: Math.floor(i / 8) }));
    const a = buildTree(leaves), b = buildTree(leaves.map((l, i) => (i === 21 ? { ...l, hash: 'x' } : l)));
    expect(diffTrees(a, a)).toEqual([]);
    expect(diffTrees(a, b)).toEqual([21]);
    expect(diffTrees(null, a)).toHaveLength(40);
  });
  it('memory LRU evicts least recently used first, by size', () => {
    const c = new MemoryLru<string>(10, v => v.length);
    c.set('a', 'aaaa'); c.set('b', 'bbbb'); c.get('a'); c.set('c', 'cccc');
    expect(c.keys()).toEqual(['a', 'c']);
    expect(c.bytes).toBe(8);
    c.set('big', 'x'.repeat(11));
    expect(c.get('big')).toBeUndefined();
  });
  it('a version bump never reads an old entry', async () => {
    const store = mapStore<number>();
    await new TwoLevelCache<number>('v1', { memCap: 10, store }).set('k', 1);
    expect(await new TwoLevelCache<number>('v1', { memCap: 10, store }).get('k')).toBe(1);
    expect(await new TwoLevelCache<number>('v2', { memCap: 10, store }).get('k')).toBeUndefined();
  });
  it('without IndexedDB (private mode) it falls back to memory', async () => {
    const c = new TwoLevelCache<number>('v1', { memCap: 10, store: mapStore(true) });
    await c.set('k', 1);
    expect(c.persistent).toBe(false);
    expect(await c.get('k')).toBe(1);
  });
  it('warm loads saved entries so synchronous reads hit after a reload', async () => {
    const store = mapStore<number>();
    await new TwoLevelCache<number>('v1', { memCap: 10, store }).set('k', 7);
    const fresh = new TwoLevelCache<number>('v1', { memCap: 10, store });
    expect(fresh.getSync('k')).toBeUndefined();
    await fresh.warm(['k', 'missing']);
    expect(fresh.getSync('k')).toBe(7);
  });
});

describe('slide maker: stability on edits (plan §10, §11)', () => {
  const edited = slides.map((s, i) => (i === 5 ? { ...s, title: s.title + ' (edited)' } : s));
  it('changing slide 5 changes only slide 5: layouts, HTML sections and the Merkle diff', () => {
    const a = layoutDeck(slides, look), b = layoutDeck(edited, look);
    expect(diffTrees(a.tree, b.tree)).toEqual([5]);
    const pa = a.slides.filter(l => l.index !== 5), pb = b.slides.filter(l => l.index !== 5);
    expect(JSON.stringify(pb)).toBe(JSON.stringify(pa));
    const sec = (h: string) => h.split('<section').slice(1);
    const ha = sec(printHtml(a, 't')), hb = sec(printHtml(b, 't'));
    const idx = a.slides.map(l => l.index);
    ha.forEach((s, k) => { if (idx[k] !== 5) expect(hb[k]).toBe(s); });
  });
  it('with a cache, only the changed slide is laid out again, and the result is identical', () => {
    const m = new Map<string, SlideLayout[]>();
    const cache = { getSync: (k: string) => m.get(k), setSync: (k: string, v: SlideLayout[]) => void m.set(k, v) };
    expect(layoutDeck(slides, look, cache).reused).toBe(0);
    const warm = layoutDeck(edited, look, cache);
    expect(warm.reused).toBe(slides.length - 1);
    expect(JSON.stringify(warm.slides)).toBe(JSON.stringify(layoutDeck(edited, look).slides));
  });
  it('a moved slide draws the same (its decoration seed is its content hash)', () => {
    const q = slides.findIndex(s => s.type === 'quote');
    const moved = [slides[0]!, slides[q]!, ...slides.slice(1).filter((_, i) => i + 1 !== q)];
    const a = layoutDeck(slides, look).slides.find(l => l.index === q)!;
    const b = layoutDeck(moved, look).slides.find(l => l.index === 1)!;
    expect(noIndex(b)).toEqual(noIndex(a));
  });
});
