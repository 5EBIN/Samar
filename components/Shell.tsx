'use client';
// The site shell: rail (desktop), top bar, mobile sheet, search and day/night mode.
// Mirrors the demo's markup and classes so app/base.css styles it unchanged.
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { CloseIcon, MenuIcon, MoonIcon, SearchIcon, SunIcon } from './icons';

export type NavTool = { id: string; name: string; route: string; category: string; preview: boolean; keywords: string; description: string; featured?: boolean };
type Props = { tools: NavTool[]; categories: string[]; guideCount: number; postCount: number; children: React.ReactNode };

// The Samar mark (Sebin, 2026-12-18): a samar tree in a cream circle on a gold square. Same drawing as public/icon.svg.
function Mark() {
  return <svg className="mark" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><rect width="100" height="100" rx="24" fill="#DFBF60" /><circle cx="50" cy="50" r="32" fill="#FEF5DB" /><path fill="#4A2E1A" d="M27 45C29 38 39 35 50 35S71 38 73 45ZM37 46h8l4 5h2l4-5h8l-10 8.5V66h-6V54.5Z" /></svg>;
}
function Brand() { return <><Mark /><span className="brand">samar</span></>; }

function NavList({ tools, categories, guideCount, postCount, path, onGo }: Omit<Props, 'children'> & { path: string; onGo?: () => void }) {
  const t = useTranslations('Shell');
  const cls = (on: boolean) => `ni${on ? ' on' : ''}`;
  return (
    <>
      <Link className={cls(path === '/')} href="/" onClick={onGo}>{t('allTools')}<small>{tools.length}</small></Link>
      {categories.map(c => (
        <details open key={c}>
          <summary>{c}</summary>
          {/* Featured also lists the tools marked featured, as the home page's Featured row does; they keep their own category too. */}
          {tools.filter(x => x.category === c || (c === 'Featured' && x.featured)).map(x => (
            <Link key={x.id} className={cls(path === x.route)} href={x.route} onClick={onGo} aria-current={path === x.route ? 'page' : undefined}>
              {x.name}{x.preview ? <small>{t('preview')}</small> : null}
            </Link>
          ))}
        </details>
      ))}
      <details open>
        <summary>{t('learn')}</summary>
        <Link className={cls(path.startsWith('/guides'))} href="/guides" onClick={onGo}>{t('guides')}<small>{guideCount}</small></Link>
        <Link className={cls(path.startsWith('/blog'))} href="/blog" onClick={onGo}>{t('blog')}<small>{postCount}</small></Link>
      </details>
    </>
  );
}

function useMode(): ['day' | 'night', () => void] {
  const [mode, setMode] = useState<'day' | 'night'>('day');
  useEffect(() => { setMode(document.documentElement.dataset.mode === 'night' ? 'night' : 'day'); }, []);
  const toggle = () => {
    const next = mode === 'night' ? 'day' : 'night';
    if (next === 'night') document.documentElement.dataset.mode = 'night'; else delete document.documentElement.dataset.mode;
    try { localStorage.setItem('mode', JSON.stringify(next)); } catch { /* storage blocked: mode lasts this page only */ }
    setMode(next);
  };
  return [mode, toggle];
}

/** Counts requests that could carry data (fetch, XHR, beacon) since the page loaded, like the demo's footer. */
function useUploadCount(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const count = () => setN(performance.getEntriesByType('resource')
      .filter(r => ['fetch', 'xmlhttprequest', 'beacon'].includes((r as PerformanceResourceTiming).initiatorType)
        && new URL(r.name, location.href).origin !== location.origin).length);
    count();
    const id = setInterval(count, 3000);
    return () => clearInterval(id);
  }, []);
  return n;
}

export default function Shell({ tools, categories, guideCount, postCount, children }: Props) {
  const t = useTranslations('Shell');
  const path = usePathname() || '/';
  const router = useRouter();
  const [mode, toggleMode] = useMode();
  const uploads = useUploadCount();
  const [sheet, setSheet] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const current = tools.find(x => x.route === path);
  const crumb = current ? current.name : path.startsWith('/blog') ? t('blog') : path.startsWith('/guides') ? t('guides') : t('allTools');

  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return tools.filter(x => `${x.name} ${x.description} ${x.keywords} ${x.category}`.toLowerCase().includes(s)).slice(0, 8);
  }, [q, tools]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (e.key === '/' && !typing) { e.preventDefault(); input.current?.focus(); }
      if (e.key === 'Escape') { setSheet(false); setQ(''); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { setSheet(false); setQ(''); }, [path]);

  const nav = { tools, categories, guideCount, postCount, path };
  return (
    <>
      <a className="skip" href="#main">{t('skip')}</a>
      <div className="shell">
        <aside className="rail">
          <Link className="head" href="/" aria-label={`Samar, ${t('allTools').toLowerCase()}`}><Brand /></Link>
          <nav id="nav" aria-label={t('tools')}><NavList {...nav} /></nav>
          <div className="foot"><b id="upl">{uploads} uploads</b> {t('uploadsNote')}</div>
        </aside>
        <div>
          <header className="top">
            <button className="ib menu" id="menuBtn" aria-label={t('openList')} aria-expanded={sheet} onClick={() => setSheet(true)}><MenuIcon /></button>
            <Link className="mbrand" href="/" aria-label={`Samar, ${t('allTools').toLowerCase()}`}><Brand /></Link>
            <div className="crumb"><Link href="/">{t('tools')}</Link> / <b id="crumb">{crumb}</b></div>
              <label className="search" htmlFor="q">
                <SearchIcon />
                <input id="q" ref={input} placeholder={t('search', { count: tools.length })} aria-label={t('searchLabel')} autoComplete="off"
                  role="combobox" aria-expanded={hits.length > 0} aria-controls="q-results" value={q}
                  onChange={e => { setQ(e.target.value); setActive(0); }}
                  onKeyDown={e => {
                    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, hits.length - 1)); }
                    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
                    if (e.key === 'Enter' && hits[active]) { router.push(hits[active].route); }
                  }} />
                <span className="kbd">/</span>
              </label>
              {q.trim() ? (
                <ul id="q-results" className="lk-results" role="listbox" aria-label={t('searchLabel')}>
                  {hits.length ? hits.map((x, i) => (
                    <li key={x.id} role="option" aria-selected={i === active}><Link href={x.route}><b>{x.name}</b><span>{x.description}</span></Link></li>
                  )) : <li className="lk-none">{t('noMatch')}</li>}
                </ul>
              ) : null}
            <span className="badge" title={t('onDeviceTitle')}><span className="dot" />{t('onDevice')}</span>
            <button className="ib" id="mode" aria-label={mode === 'night' ? t('toDay') : t('toNight')} title={mode === 'night' ? t('toDay') : t('toNight')} onClick={toggleMode}>
              {mode === 'night' ? <SunIcon /> : <MoonIcon />}
            </button>
          </header>
          <main className="lk-main" id="main" tabIndex={-1}>{children}</main>
        </div>
      </div>
      <div className="sheet" id="sheet" hidden={!sheet} onClick={e => { if (e.target === e.currentTarget) setSheet(false); }}>
        <div>
          <div className="spread lk-sheet-head"><span className="brand">samar</span>
            <button className="ib" id="sheetX" aria-label={t('closeList')} onClick={() => setSheet(false)}><CloseIcon /></button></div>
          <nav id="nav2" aria-label={t('tools')}><NavList {...nav} onGo={() => setSheet(false)} /></nav>
        </div>
      </div>
      <div id="toast" className="toast" role="status" aria-live="polite" />
    </>
  );
}
