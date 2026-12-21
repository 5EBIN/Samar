import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import './base.css';
import './globals.css';
import Shell, { type NavTool } from '@/components/Shell';
import SwRegister from '@/components/SwRegister';
import UpdateBanner from '@/components/UpdateBanner';
import { categories, guides, posts, tools } from '@/lib/registry';
import { SITE_NAME, SITE_URL } from '@/lib/site';
import { homeDescription, homeTitle, social } from '@/lib/seo';
import assets from '@/lib/vendor-assets.json';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: homeTitle(tools.length), template: `%s | ${SITE_NAME}` },
  description: homeDescription(tools.length),
  ...social('/', homeTitle(tools.length), homeDescription(tools.length)),
  // Sebin's logo (2026-12-21): one linked favicon.ico holding 16, 32 and 48 px (48 is what search results need).
  // Browsers fetch every linked icon size, so the PNGs (48-512) are only in the app manifest, and iOS finds
  // /apple-touch-icon.png by its fixed name without a link.
  icons: { icon: [{ url: '/favicon.ico', sizes: '16x16 32x32 48x48' }] },
  manifest: '/manifest.webmanifest',
  referrer: 'no-referrer',
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1,
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ffffff' }, { media: '(prefers-color-scheme: dark)', color: '#0d0d0b' }],
};

const navTools: NavTool[] = tools.map(t => ({ id: t.id, name: t.name, route: t.route, category: t.category, preview: t.preview, keywords: t.keywords, description: t.description, ...(t.featured ? { featured: true } : {}) }));

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const messages = await getMessages();
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Order matters: DOMPurify, then the Trusted Types default policy, then the saved day/night mode.
            scripts/externalize-inline-scripts.mjs moves these to the top of <head> after the build. */}
        <script src={assets.purify} data-lk-boot="1" />
        <script src="/tt-policy.js" data-lk-boot="2" />
        <script src="/theme-init.js" data-lk-boot="3" />
        {/* Vercel Web Analytics, page views only: va-init.js drops other events and cuts query strings and hashes from
            the reported address, then Vercel's script (served by Vercel on this origin) sends page views to
            /_vercel/insights/*. Both are same-origin files, so the CSP stays script-src 'self'. */}
        <script defer src="/va-init.js" />
        <script defer src="/_vercel/insights/script.js" />
      </head>
      <body>
        <NextIntlClientProvider locale="en" messages={messages}>
          <Shell tools={navTools} categories={categories.map(c => c.name)} guideCount={guides.length} postCount={posts.length}>{children}</Shell>
          <SwRegister />
          <UpdateBanner />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
