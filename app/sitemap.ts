import type { MetadataRoute } from 'next';
import { allRoutes, guideBySlug, postBySlug } from '@/lib/registry';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return allRoutes().map(r => {
    const doc = r.startsWith('/guides/') ? guideBySlug(r.slice(8)) : r.startsWith('/blog/') ? postBySlug(r.slice(6)) : undefined;
    return { url: r === '/' ? SITE_URL : SITE_URL + r /* same form as the canonical (no trailing slash) */, ...(doc ? { lastModified: doc.updated } : {}) };
  });
}
