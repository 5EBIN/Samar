// The legacy ratchet's successor: no raw HTML writes and no inline styles, in the source or the served HTML.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { count, scanHtml, scanSource } from '../../scripts/html-style-check.mjs';

describe('html-style-check', () => {
  it('counts HTML writes and inline styles', () => {
    expect(count("a.innerHTML='x';b.innerHTML+='y';c.innerHTML==d;e.insertAdjacentHTML('beforeend',z)")).toEqual({ htmlWrites: 3, inlineStyles: 0 });
    expect(count('<div dangerouslySetInnerHTML={{ __html: x }} />')).toEqual({ htmlWrites: 1, inlineStyles: 0 });
    expect(count('`<div style="a">` + "<b style=\\"c\\">" ; el.style.cssText="x"; el.setAttribute("style","y"); <p style={{ margin: 0 }} />')).toEqual({ htmlWrites: 0, inlineStyles: 5 });
    expect(count('el.style.width = "3px"; sheet.replaceSync(css)')).toEqual({ htmlWrites: 0, inlineStyles: 0 });
  });
  it('the source has none (SafeHtml is the one HTML writer)', () => expect(scanSource()).toEqual([]));
  it('finds a write or a style added anywhere in the source', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-hs-'));
    fs.mkdirSync(path.join(tmp, 'components'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'tools/x'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'components/SafeHtml.tsx'), '<div dangerouslySetInnerHTML={{ __html: h }} />');
    fs.writeFileSync(path.join(tmp, 'tools/x/ui.tsx'), '<div style={{ color: "red" }} dangerouslySetInnerHTML={{ __html: h }} />');
    expect(scanSource(tmp)).toEqual(['tools/x/ui.tsx: 1 htmlWrites', 'tools/x/ui.tsx: 1 inlineStyles']);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  it('counts style attributes and <style> in served HTML', () => {
    expect(scanHtml('<p style="margin:0">a</p><style>.a{}</style><div class="style">style=</div>')).toBe(2);
  });
});
