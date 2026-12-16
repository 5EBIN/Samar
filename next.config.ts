import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { readBuildId } from './scripts/build-id.mjs';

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
  // The build id (scripts/build-id.mjs), so a tab can tell that a newer Localkit was deployed (core/update.ts).
  env: { NEXT_PUBLIC_LK_BUILD: readBuildId() },
};
export default withNextIntl(config);
