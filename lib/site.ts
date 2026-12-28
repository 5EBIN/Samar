import { siteUrl } from './site-url.mjs';

// The site URL: NEXT_PUBLIC_SITE_URL, with the production address as the fallback (lib/site-url.mjs).
export const SITE_URL = siteUrl({ NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL, VERCEL: process.env.VERCEL });
export const SITE_NAME = 'Samar';

/** Canonical URL and hreflang alternates for a page. English only for now; x-default points at the same page. */
export function alternatesFor(path: string) {
  return { canonical: path, languages: { en: path, 'x-default': path } };
}
