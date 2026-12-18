import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import flagsJson from './manifest/flags.json';
import { readBuildId } from './scripts/build-id.mjs';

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
  // The build id (scripts/build-id.mjs), so a tab can tell that a newer Localkit was deployed (core/update.ts).
  env: { LK_BUILD_RAG_ANSWER: flagsJson['rag-answer'] === true || preview.includes('rag-answer') ? '1' : '0', LK_BUILD_SLIDES: flagsJson.slides === true || preview.includes('slides') ? '1' : '0', NEXT_PUBLIC_LK_BUILD: readBuildId() },
};
export default withNextIntl(config);
