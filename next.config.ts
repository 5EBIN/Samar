import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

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
};
export default withNextIntl(config);
