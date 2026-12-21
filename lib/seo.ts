// Search and share metadata (Sebin, 2026-12-21): Open Graph and Twitter tags for every page.
// JSON-LD is written into the HTML at build time (lib/jsonld.mjs, scripts/inject-jsonld.mjs), not rendered here.
import type { Metadata } from 'next';
import { SITE_NAME } from '@/lib/site';

export const OG_IMAGE = { url: '/og.png', width: 1200, height: 630, alt: 'samar: Work on your files without handing them over.' };

/** Open Graph and Twitter tags for one page. Next replaces the layout's openGraph per page, so every page sends all of it. */
export function social(path: string, title: string, description: string): Pick<Metadata, 'openGraph' | 'twitter'> {
  return {
    openGraph: { type: 'website', siteName: SITE_NAME, locale: 'en', url: path, title, description, images: [OG_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [OG_IMAGE.url] },
  };
}

/** Search wording for a tool page where it differs from the tool's name and one-line description (Sebin, 2026-12-21). */
export const TOOL_SEO: Record<string, { title: string; description: string }> = {
  sitemaker: {
    title: 'Free cafe website builder for small businesses | Samar',
    description: 'Add your menu, hours and address and get your café or shop website as HTML or a React or Vue code zip. Free, no sign-up. Host it on your own domain.',
  },
};

export const homeTitle = (n: number) => `${SITE_NAME}: ${n} free tools that never upload your files`;
export const homeDescription = (n: number) => `${n} free browser tools: compress PDFs, OCR scans, remove backgrounds, clean CSV and Excel, make slides and websites. Files never leave your device.`;
