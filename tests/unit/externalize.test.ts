import { describe, expect, it } from 'vitest';
import { transform } from '../../scripts/externalize-inline-scripts.mjs';

describe('externalize-inline-scripts', () => {
  const html = '<html><head><meta charSet="utf-8"/><script src="/_next/a.js" async=""></script><script src="/theme-init.js" data-lk-boot="3"></script></head>'
    + '<body><script>self.__next_f.push([1,"x"])</script><script type="application/ld+json">{"a":1}</script><script src="/tt-policy.js" data-lk-boot="2"></script>'
    + '<script src="/vendor/dompurify/3.5.1/purify.min.js" data-lk-boot="1"></script></body></html>';
  const files: Record<string, string> = {};
  const { html: out, moved } = transform(html, (h: string, body: string) => { files[h] = body; });
  it('moves executable inline scripts into same-origin files, in place', () => {
    expect(moved).toBe(1);
    expect(Object.values(files)).toEqual(['self.__next_f.push([1,"x"])']);
    expect(out).toMatch(/<script src="\/_inline\/[0-9a-f]{16}\.js"><\/script><script type="application\/ld\+json">/);
  });
  it('leaves JSON data blocks inline', () => expect(out).toContain('<script type="application/ld+json">{"a":1}</script>'));
  it('puts the boot scripts first in <head>, in order', () => {
    const head = out.slice(0, out.indexOf('</head>'));
    const i = (s: string) => head.indexOf(s);
    expect(i('purify.min.js')).toBeGreaterThan(0);
    expect(i('purify.min.js')).toBeLessThan(i('tt-policy.js'));
    expect(i('tt-policy.js')).toBeLessThan(i('theme-init.js'));
    expect(i('theme-init.js')).toBeLessThan(i('/_next/a.js'));
  });
});
