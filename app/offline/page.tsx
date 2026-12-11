// The offline fallback (precached): shown when a page that was never opened on this device is asked for offline.
import type { Metadata } from 'next';
import Link from 'next/link';
import OfflineList from '@/components/OfflineList';
import { tools } from '@/lib/registry';

export const metadata: Metadata = { title: 'You are offline', robots: { index: false, follow: false } };

export default function OfflinePage() {
  const list = tools.map(t => ({ id: t.id, name: t.name, route: t.route, needsEngine: t.engines.length > 0 }));
  return (
    <main className="page">
      <section className="sec">
        <h1>You are offline</h1>
        <p>This page has not been opened on this device yet, so it needs a connection the first time. These tools work offline here:</p>
        <OfflineList tools={list} />
        <p className="note"><Link href="/">Back to all tools</Link></p>
      </section>
    </main>
  );
}
