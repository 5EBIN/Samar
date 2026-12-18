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
import assets from '@/lib/vendor-assets.json';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME}: ${tools.length} free tools that never upload your files`, template: `%s | ${SITE_NAME}` },
  description: `${tools.length} free browser tools: compress PDFs, OCR scans, remove backgrounds, clean CSV and Excel, make slides and websites. Files never leave your device.`,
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
