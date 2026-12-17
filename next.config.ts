import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import flagsJson from './manifest/flags.json';

const preview = (process.env.NEXT_PUBLIC_LK_PREVIEW_FLAGS ?? '').split(',').map(s => s.trim());
const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

// Static export: next.config headers() are ignored, so security headers live in vercel.json
// (served the same way locally by scripts/serve-with-headers.mjs).
const config: NextConfig = {
  output: 'export',
  trailingSlash: false,
  images: { unoptimized: true },
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  typedRoutes: false,
  // Build-time switch for a flagged tool's UI: when the Slide maker is off, its entry is left out of tools/ported.tsx
  // entirely, so its chunks do not change how other pages' JavaScript is split (12-17: it added 14 KB to them).
  env: { LK_BUILD_SLIDES: flagsJson.slides === true || preview.includes('slides') ? '1' : '0' },
};
export default withNextIntl(config);
