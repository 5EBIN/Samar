// The one place the site's public address is decided (Sebin, 2026-12-28, Search Console audit). Canonicals, the
// sitemap, robots.txt, share tags and JSON-LD all use it. NEXT_PUBLIC_SITE_URL wins when it is set, except that a
// Vercel build never uses localhost or a *.vercel.app address; with nothing set, the production address is used, so
// a missing variable can never put localhost or a preview address into what search engines read.
export const PRODUCTION_URL = 'https://samar.orchideai.com';

/** @param {Record<string, string | undefined>} env */
export function siteUrl(env = process.env) {
  const raw = (env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
  if (!raw) return PRODUCTION_URL;
  let u;
  try { u = new URL(raw); } catch { return PRODUCTION_URL; }
  const throwaway = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) || u.hostname.endsWith('.vercel.app');
  if (env.VERCEL && throwaway) return PRODUCTION_URL;
  return raw;
}
