import type { MetadataRoute } from 'next';
import { tools } from '@/lib/registry';

export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Samar', short_name: 'Samar',
    description: `${tools.length} free tools that never upload your files.`,
    start_url: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#ffffff',
    icons: [
      { src: '/icon-48.png', sizes: '48x48', type: 'image/png' },
      { src: '/icon-96.png', sizes: '96x96', type: 'image/png' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  };
}
