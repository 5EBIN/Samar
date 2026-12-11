import type { MetadataRoute } from 'next';
import { tools } from '@/lib/registry';

export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Localkit', short_name: 'Localkit',
    description: `${tools.length} free tools that never upload your files.`,
    start_url: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#ffffff',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
