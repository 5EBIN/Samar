'use client';
// The update banner and the checks behind it (core/update.ts, Sebin 12-16). Checks /version.json a few seconds after a
// page opens, when the tab becomes visible again, when the network comes back, when a new service worker takes over,
// and every 10 minutes while the tab is visible. Remembers whether the user has loaded a file or typed into a tool on
// this page, since a reload would lose that.
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { BUILD, UPDATE_EVENT, UPDATED, checkVersion, isStale, markWork, newPage, reloadByUser } from '@/core/update';

const EVERY_MS = 10 * 60_000, FIRST_MS = 3000;

function isWork(e: Event) {
  const t = e.target as HTMLElement | null;
  if (e.type === 'change') return t instanceof HTMLInputElement && t.type === 'file' && (t.files?.length ?? 0) > 0;
  if (e.type === 'drop') return ((e as DragEvent).dataTransfer?.files.length ?? 0) > 0;
  if (e.type === 'paste') return ((e as ClipboardEvent).clipboardData?.files.length ?? 0) > 0 || !!t?.closest?.('main');
  // Typing into a tool (a text box in the page's main content), not the site search in the header.
  return !!t && (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement || t.isContentEditable) && !!t.closest('main');
}

export default function UpdateBanner() {
  const [show, setShow] = useState(false);
  const path = usePathname(), first = useRef(true);

  useEffect(() => {
    document.documentElement.dataset.lkBuild = BUILD; // which build this tab runs, for support and the update test
    const work = (e: Event) => { if (isWork(e)) markWork(); };
    const kinds = ['change', 'drop', 'paste', 'input'] as const;
    kinds.forEach(k => document.addEventListener(k, work, true));
    const onUpdate = () => setShow(isStale());
    const check = () => { if (document.visibilityState === 'visible') void checkVersion(); };
    window.addEventListener(UPDATE_EVENT, onUpdate);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    navigator.serviceWorker?.addEventListener('controllerchange', check);
    const t = setTimeout(check, FIRST_MS), iv = setInterval(check, EVERY_MS);
    return () => {
      kinds.forEach(k => document.removeEventListener(k, work, true));
      window.removeEventListener(UPDATE_EVENT, onUpdate);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
      navigator.serviceWorker?.removeEventListener('controllerchange', check);
      clearTimeout(t); clearInterval(iv);
    };
  }, []);

  // A new page in this tab: the previous page's files are gone, so an idle tab may reload itself again.
  useEffect(() => { if (first.current) { first.current = false; return; } newPage(); }, [path]);

  if (!show) return null;
  return (
    <div className="updbar" role="status">
      <span>{UPDATED}</span>
      <button type="button" className="btn p" onClick={reloadByUser}>Reload</button>
    </div>
  );
}
