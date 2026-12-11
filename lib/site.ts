// The site URL comes only from NEXT_PUBLIC_SITE_URL (CLAUDE.md). Local builds fall back to localhost.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:4173').replace(/\/$/, '');
export const SITE_NAME = 'Localkit';
