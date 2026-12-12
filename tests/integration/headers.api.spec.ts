import { test, expect } from '@playwright/test';
import fs from 'node:fs';

// Security check 12: every page is served with the CSP and the other security headers from vercel.json.
const routes = JSON.parse(fs.readFileSync('manifest/routes.json', 'utf8')) as Record<string, string>;
const PAGES = [...new Set(['/', '/guides', '/blog', '/privacy', '/terms', '/licenses', ...Object.values(routes)])];

for (const p of PAGES) {
  test(`security headers on ${p}`, async ({ request }) => {
    const r = await request.get(p);
    expect(r.status()).toBe(200);
    const h = r.headers();
    const csp = h['content-security-policy'] ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-eval'/);
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("require-trusted-types-for 'script'");
    // M3: the legacy bridge is gone, so neither legacy-phase exception remains.
    expect(csp).toMatch(/(?:^|;\s*)style-src 'self'(?:;|$)/);
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).toMatch(/(?:^|;\s*)trusted-types default dompurify(?:;|$)/);
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('no-referrer');
    expect(h['cross-origin-opener-policy']).toBe('same-origin');
    expect(h['permissions-policy']).toContain('camera=()');
    expect(h['permissions-policy']).toContain('microphone=()'); // nothing records sound while speech to text is off
    expect(h['permissions-policy']).not.toContain('bluetooth'); // Chromium rejects the name and logs an error on every page
    expect(h['strict-transport-security']).toContain('max-age=');
  });
}

test('the service worker is never cached', async ({ request }) => {
  const r = await request.get('/sw.js');
  expect(r.status()).toBe(200);
  expect(r.headers()['cache-control']).toContain('no-cache');
});

test('path traversal is refused', async ({ request }) => {
  for (const p of ['/..%2f..%2fetc/passwd', '/%2e%2e/package.json', '/legacy/..%2F..%2Fvercel.json']) {
    const r = await request.get(p);
    expect(r.status()).toBe(404);
  }
});
