// Security test 5: window.LocalkitLegacy and __LK_ASSETS cannot be overwritten after the legacy runtime loads.
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { read, readJson } from '../helpers';

function load() {
  const dom = new JSDOM('<!doctype html><main id="root"></main>', { runScripts: 'outside-only', url: 'https://localkit.test/', pretendToBeVisual: true });
  const w = dom.window as unknown as Window & { __LK_ASSETS: Record<string, string>; LocalkitLegacy: { ids: string[]; mount: unknown } };
  w.__LK_ASSETS = { ...readJson<Record<string, string>>('legacy/assets.json') };
  dom.window.eval(read('legacy/legacy-runtime.js'));
  return w;
}

describe('frozen legacy globals', () => {
  const w = load();
  it('registers all 51 tools', () => expect(w.LocalkitLegacy.ids).toHaveLength(51));
  it('LocalkitLegacy cannot be replaced, changed or deleted', () => {
    const before = w.LocalkitLegacy;
    expect(() => { 'use strict'; (w as unknown as Record<string, unknown>).LocalkitLegacy = {}; }).toThrow();
    expect(() => { (w.LocalkitLegacy as unknown as Record<string, unknown>).mount = () => 0; }).toThrow();
    expect(() => { delete (w as unknown as Record<string, unknown>).LocalkitLegacy; }).toThrow();
    expect(w.LocalkitLegacy).toBe(before);
    expect(Object.isFrozen(w.LocalkitLegacy)).toBe(true);
  });
  it('__LK_ASSETS cannot be replaced or edited', () => {
    const before = w.__LK_ASSETS.pdflib;
    expect(() => { (w as unknown as Record<string, unknown>).__LK_ASSETS = { pdflib: 'https://evil.example/x.js' }; }).toThrow();
    expect(() => { w.__LK_ASSETS.pdflib = 'https://evil.example/x.js'; }).toThrow();
    expect(() => { Object.defineProperty(w, '__LK_ASSETS', { value: {} }); }).toThrow();
    expect(w.__LK_ASSETS.pdflib).toBe(before);
  });
});
