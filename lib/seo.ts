// Search and share metadata (Sebin, 2026-12-21): Open Graph and Twitter tags for every page, and JSON-LD for
// the home page (WebSite, Organization), tool pages (WebApplication) and breadcrumbs. No FAQ or HowTo markup.
import type { Metadata } from 'next';
import { SITE_NAME, SITE_URL } from '@/lib/site';

export const OG_IMAGE = { url: '/og.png', width: 1200, height: 630, alt: 'samar: Work on your files without handing them over.' };

/** Open Graph and Twitter tags for one page. Next replaces the layout's openGraph per page, so every page sends all of it. */
export function social(path: string, title: string, description: string): Pick<Metadata, 'openGraph' | 'twitter'> {
  return {
    openGraph: { type: 'website', siteName: SITE_NAME, locale: 'en', url: path, title, description, images: [OG_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [OG_IMAGE.url] },
  };
}

const abs = (path: string) => (path === '/' ? `${SITE_URL}/` : SITE_URL + path);

export const websiteLd = () => ({ '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: abs('/') });
export const organizationLd = () => ({ '@context': 'https://schema.org', '@type': 'Organization', name: SITE_NAME, url: abs('/'), logo: abs('/icon-512.png') });

/** schema.org applicationCategory for each tool category. */
const APP_CATEGORY: Record<string, string> = { Design: 'DesignApplication', Developer: 'DeveloperApplication' };
export const webAppLd = (t: { name: string; description: string; route: string; category: string }) => ({
  '@context': 'https://schema.org', '@type': 'WebApplication', name: t.name, description: t.description, url: abs(t.route),
  applicationCategory: APP_CATEGORY[t.category] ?? 'UtilitiesApplication', operatingSystem: 'Any (web browser)', isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
});

/** Every step but the last carries its address; the last is the page itself. */
export const breadcrumbLd = (steps: { name: string; path: string }[]) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: steps.map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: s.name, item: abs(s.path) })),
});

export const homeTitle = (n: number) => `${SITE_NAME}: ${n} free tools that never upload your files`;
export const homeDescription = (n: number) => `${n} free browser tools: compress PDFs, OCR scans, remove backgrounds, clean CSV and Excel, make slides and websites. Files never leave your device.`;
