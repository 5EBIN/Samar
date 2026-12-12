// Security test 4: only same-origin /vendor/... (and Next's chunks and /sw.js) can become script URLs, and every
// vendored file matches vendor.lock.json; a tampered file is refused.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadTrustedTypesPolicy, readJson, ROOT } from '../helpers';

const { rules } = loadTrustedTypesPolicy();
const assets = readJson<Record<string, string>>('lib/vendor-assets.json');

describe('script URL allow-list (Trusted Types default policy)', () => {
  it.each([...Object.values(assets).filter(p => /\.m?js$/.test(p)), '/vendor/tesseract.js/7.0.0/localkit-worker.js', '/_next/static/chunks/abc-123.js', '/sw.js'])('allows %s', u => {
    expect(rules.createScriptURL(u)).toBe(u);
  });
  it.each([
    'https://evil.example/x.js', '//evil.example/x.js', 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    '/vendor/../x.js', '/vendor/%2e%2e/x.js', '/vendor/pdf-lib/1.17.1/../../../tt-policy.js', '/vendor/pdf-lib/1.17.1/pdf-lib.min.js?x=1',
    '/vendor/pdf-lib/1.17.1/pdf-lib.min.js#x', 'data:text/javascript,alert(1)', 'blob:https://localkit.test/123', 'javascript:alert(1)',
    '/legacy/legacy-runtime.js', '/legacy/regex-worker.js', '/legacy/other.js', '/tt-policy.js', '/vendor/pdf-lib/latest/x.js', '/_inline/abc.js',
  ])('refuses %s', u => expect(() => rules.createScriptURL(u)).toThrow(/Blocked/));
  it('every path in lib/vendor-assets.json points into /vendor', () => {
    for (const p of Object.values(assets)) expect(p).toMatch(/^\/vendor\/[a-z0-9.-]+\/\d+\.\d+\.\d+\/[\w./-]+$/);
  });
});

const lock = readJson<{ files: Record<string, string> }>('vendor.lock.json').files;
const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
export function verify(vendorRoot: string): string[] {
  const bad: string[] = [];
  for (const [p, h] of Object.entries(lock)) {
    const f = path.join(vendorRoot, p.replace(/^\/vendor\//, ''));
    if (!fs.existsSync(f) || sha(f) !== h) bad.push(p);
  }
  return bad;
}

describe('vendor.lock.json', () => {
  it('lists every vendored file, and every hash matches', () => {
    expect(Object.keys(lock).length).toBeGreaterThan(100);
    expect(verify(path.join(ROOT, 'public/vendor'))).toEqual([]);
  });
  it('a tampered file is refused', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-vendor-'));
    fs.cpSync(path.join(ROOT, 'public/vendor'), tmp, { recursive: true });
    const target = Object.keys(lock).find(p => p.endsWith('purify.min.js'))!;
    fs.appendFileSync(path.join(tmp, target.replace(/^\/vendor\//, '')), '\n;window.x=1');
    expect(verify(tmp)).toEqual([target]);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});
