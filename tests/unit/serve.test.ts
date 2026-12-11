import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { headersFor, resolveFile, sourceToRegExp } from '../../scripts/serve-with-headers.mjs';
import { readJson, ROOT } from '../helpers';

const config = readJson<{ headers: { source: string; headers: { key: string; value: string }[] }[] }>('vercel.json');

describe('serve-with-headers', () => {
  it('turns vercel.json sources into anchored patterns', () => {
    expect(sourceToRegExp('/(.*)').test('/pdf/compress-pdf')).toBe(true);
    expect(sourceToRegExp('/sw.js').test('/swajs')).toBe(false);
  });
  it('applies the security headers to every path', () => {
    for (const p of ['/', '/pdf/compress-pdf', '/vendor/fflate/0.8.3/index.js', '/sw.js'])
      expect(headersFor(config, p)['Content-Security-Policy']).toContain("frame-ancestors 'none'");
  });
  it('never serves a file outside the folder', () => {
    const dir = path.join(ROOT, 'public');
    expect(resolveFile(dir, '/../package.json')).toBeNull();
    expect(resolveFile(dir, '/%2e%2e/package.json')).toBeNull();
    expect(resolveFile(dir, '/a%00b')).toBeNull();
    expect(resolveFile(dir, '/tt-policy.js')).toBe(path.join(dir, 'tt-policy.js'));
  });
});
