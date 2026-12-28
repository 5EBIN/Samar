// The site's public address (Sebin, 2026-12-28): never localhost or a preview address in a Vercel build.
import { describe, expect, it } from 'vitest';
import { PRODUCTION_URL, siteUrl } from '@/lib/site-url.mjs';

describe('siteUrl', () => {
  it('falls back to the production address when nothing is set', () => {
    expect(siteUrl({})).toBe(PRODUCTION_URL);
    expect(siteUrl({ VERCEL: '1' })).toBe('https://samar.orchideai.com');
  });
  it('uses NEXT_PUBLIC_SITE_URL without a trailing slash', () => {
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'https://samar.orchideai.com/' })).toBe('https://samar.orchideai.com');
  });
  it('never uses localhost or *.vercel.app on Vercel', () => {
    expect(siteUrl({ VERCEL: '1', NEXT_PUBLIC_SITE_URL: 'http://localhost:4173' })).toBe(PRODUCTION_URL);
    expect(siteUrl({ VERCEL: '1', NEXT_PUBLIC_SITE_URL: 'https://samar-git-dev-x.vercel.app' })).toBe(PRODUCTION_URL);
  });
  it('lets a local test server use its own address', () => {
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:4173' })).toBe('http://127.0.0.1:4173');
  });
  it('ignores a value that is not a URL', () => {
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'samar' })).toBe(PRODUCTION_URL);
  });
});
