// The site URL comes only from NEXT_PUBLIC_SITE_URL (CLAUDE.md). Local builds fall back to localhost.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:4173').replace(/\/$/, '');
export const SITE_NAME = 'Localkit';

/** Canonical URL and hreflang alternates for a page. English only for now; x-default points at the same page. */
export function alternatesFor(path: string) {
  return { canonical: path, languages: { en: path, 'x-default': path } };
}
