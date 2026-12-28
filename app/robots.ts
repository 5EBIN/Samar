import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-static';

// Nothing is disallowed (Sebin, 2026-12-28): pages load their scripts from /_inline/ and /vendor/, and a crawler must
// fetch those to render a page the way a visitor sees it.
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', allow: '/' }], sitemap: `${SITE_URL}/sitemap.xml` };
}
