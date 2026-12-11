import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { count, countDir } from '../../scripts/legacy-ratchet.mjs';
import { readJson, ROOT } from '../helpers';

describe('legacy ratchet', () => {
  it('counts HTML writes and inline styles', () => {
    expect(count("a.innerHTML='x';b.innerHTML+='y';c.innerHTML==d;e.insertAdjacentHTML('beforeend',z)")).toEqual({ htmlWrites: 3, inlineStyles: 0 });
    expect(count('`<div style="a">` + "<b style=\\"c\\">" ; el.style.cssText="x"; el.setAttribute("style","y")')).toEqual({ htmlWrites: 0, inlineStyles: 4 });
  });
  it('legacy/ is at or below the baseline', () => {
    const base = readJson<{ htmlWrites: number; inlineStyles: number }>('scripts/legacy-ratchet.json');
    const now = countDir(path.join(ROOT, 'legacy'));
    expect(now.htmlWrites).toBeLessThanOrEqual(base.htmlWrites);
    expect(now.inlineStyles).toBeLessThanOrEqual(base.inlineStyles);
  });
});
