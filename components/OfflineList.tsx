'use client';
// The tools that work offline on this device right now, checked against the caches (used by /offline).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { offlineStatus } from '@/core/offline';

type T = { id: string; name: string; route: string; needsEngine: boolean };

export default function OfflineList({ tools }: { tools: T[] }) {
  const [ready, setReady] = useState<T[] | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all(tools.map(async t => ((await offlineStatus(t.route, t.needsEngine)) === 'ready' ? t : null)))
      .then(r => { if (live) setReady(r.filter((t): t is T => !!t)); });
    return () => { live = false; };
  }, [tools]);
  if (!ready) return <p className="note">Checking which tools are on this device…</p>;
  if (!ready.length) return <p data-offline-list="empty">No tools are saved on this device yet. Open a tool once while online and it will work offline after that.</p>;
  return <ul className="rules" data-offline-list="ready">{ready.map(t => <li key={t.id}><Link href={t.route}>{t.name}</Link></li>)}</ul>;
}
