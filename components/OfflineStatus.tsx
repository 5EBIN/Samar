'use client';
// "Works offline" only after checking the cache; otherwise "Needs one online use first" (Sebin's offline rules).
import { useEffect, useState } from 'react';
import { noteEngineUse, offlineStatus, type OfflineState } from '@/core/offline';

export default function OfflineStatus({ needsEngine }: { needsEngine: boolean }) {
  const [s, setS] = useState<OfflineState>('unknown');
  useEffect(() => {
    let live = true;
    const check = () => {
      const seen = performance.getEntriesByType('resource').map(e => e.name);
      void offlineStatus(location.pathname, needsEngine, seen).then(v => { if (live) setS(v); });
    };
    check();
    // Tools still on the legacy bridge load their engines as /vendor/ scripts rather than through the engine client.
    let po: PerformanceObserver | undefined;
    try {
      po = new PerformanceObserver(l => { if (l.getEntries().some(e => new URL(e.name, location.href).pathname.startsWith('/vendor/'))) noteEngineUse(); });
      po.observe({ type: 'resource', buffered: true });
    } catch { /* old browser: the engine client still records */ }
    // The service worker caches this page's files as they load, so look again shortly after, and after each engine run.
    const t = setTimeout(check, 3000);
    window.addEventListener('lk-offline', check);
    navigator.serviceWorker?.addEventListener('controllerchange', check);
    return () => { live = false; po?.disconnect(); clearTimeout(t); window.removeEventListener('lk-offline', check); navigator.serviceWorker?.removeEventListener('controllerchange', check); };
  }, [needsEngine]);
  if (s === 'unknown' || s === 'unsupported') return null;
  return s === 'ready'
    ? <p className="lk-off" data-offline="ready"><span className="pill ok">Works offline</span></p>
    : <p className="lk-off" data-offline="needs-use"><span className="pill">Needs one online use first</span></p>;
}
