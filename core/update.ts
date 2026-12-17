'use client';
// Update reload (Sebin 12-16). A tab opened before a deploy keeps running the older build's code; a new tool page or
// engine reached from it can then fail ("Unknown operation"). Each build carries an id (scripts/build-id.mjs), and the
// tab compares its own with /version.json.
//   - Nothing loaded and no job running: the tab reloads itself, at most once for each new build (no reload loops).
//   - Otherwise the user's files stay put: a banner asks them to reload, and no NEW job starts on the older code.
//   - An engine that does not know an operation, or a worker from another build, shows the same message, not the raw error.
// /version.json is a same-origin file with no user data in the request; nothing else is sent.
import { EngineError } from '@/engines/types';
import { VERSION_URL } from '@/sw/rules';

export const BUILD = process.env.NEXT_PUBLIC_LK_BUILD ?? 'dev';
/** Sebin's wording (12-16). */
export const UPDATED = 'Localkit was updated — reload to keep using it';
export const UPDATE_EVENT = 'lk-update';
/** sessionStorage: the build this tab last reloaded itself for. */
const GUARD = 'lk-auto-reload';
/** How old the last check may be when a job starts, and how long a job start waits for a check. */
const FRESH_MS = 60_000, WAIT_MS = 1500;

const s = { latest: null as string | null, mismatch: false, work: false, jobs: 0, lastCheck: 0, reloading: false };

export const isStale = () => s.mismatch || (s.latest !== null && s.latest !== BUILD);
export const updateState = () => ({ ...s, stale: isStale() });

/** Whether to reload on its own: only when nothing would be lost and this tab has not already reloaded for that build. */
export function decide(o: { work: boolean; jobs: number; guard: string | null; latest: string }): 'reload' | 'banner' {
  return !o.work && o.jobs === 0 && o.guard !== o.latest ? 'reload' : 'banner';
}

const guard = () => { try { return sessionStorage.getItem(GUARD); } catch { return null; } };
const setGuard = (v: string) => { try { sessionStorage.setItem(GUARD, v); } catch { /* private mode: the banner still works */ } };

function act() {
  if (!isStale() || s.reloading) return;
  const latest = s.latest ?? `mismatch-${BUILD}`;
  if (decide({ work: s.work, jobs: s.jobs, guard: guard(), latest }) === 'reload') { setGuard(latest); void reloadNow(); return; }
  window.dispatchEvent(new Event(UPDATE_EVENT));
}

/** Reads /version.json; returns the deployed build id, or null when it can't tell (offline, an error, next dev). */
export async function checkVersion(fetchFn: typeof fetch = fetch): Promise<string | null> {
  if (BUILD === 'dev') return null;
  try {
    const r = await fetchFn(VERSION_URL, { cache: 'no-store' });
    s.lastCheck = Date.now();
    if (!r.ok) return null;
    const v = ((await r.json()) as { build?: unknown }).build;
    if (typeof v !== 'string' || !v) return null;
    if (v !== BUILD) { s.latest = v; act(); }
    return v;
  } catch { return null; }
}

/** Lets a newer service worker take over first (it drops the older build's caches), then reloads. */
export async function reloadNow() {
  s.reloading = true;
  try {
    const sw = navigator.serviceWorker, reg = await sw?.getRegistration();
    if (reg) {
      await reg.update().catch(() => {});
      if (reg.installing || reg.waiting) {
        await new Promise<void>(ok => { const t = setTimeout(ok, 3000); sw.addEventListener('controllerchange', () => { clearTimeout(t); ok(); }, { once: true }); });
      }
    }
  } catch { /* reload anyway */ }
  location.reload();
}

/** The user clicked Reload in the banner. */
export function reloadByUser() { setGuard(s.latest ?? `mismatch-${BUILD}`); void reloadNow(); }

/** The user loaded a file or typed into the tool: from now on this tab never reloads itself. */
export function markWork() { s.work = true; }
/** A new page was opened in this tab (its files are gone with the old page): it may reload itself again. */
export function newPage() { s.work = false; act(); }

/** Called when a job starts. A NEW job waits briefly for a fresh check and does not start on an older build's code. */
export async function startJob(): Promise<() => void> {
  if (s.jobs === 0) {
    if (Date.now() - s.lastCheck > FRESH_MS) await Promise.race([checkVersion(), new Promise(ok => setTimeout(ok, WAIT_MS))]);
    if (isStale()) { s.work = true; window.dispatchEvent(new Event(UPDATE_EVENT)); throw new EngineError(UPDATED); }
  }
  s.jobs++; s.work = true;
  let done = false;
  return () => { if (done) return; done = true; s.jobs--; };
}

/** An engine and the page are from different builds (its build id differs, or it doesn't know the operation). */
export function engineMismatch(): EngineError {
  s.mismatch = true; s.work = true;
  window.dispatchEvent(new Event(UPDATE_EVENT));
  void checkVersion();
  return new EngineError(UPDATED);
}
export const isUnknownOperation = (e: unknown) => e instanceof Error && /^Unknown operation\.?$/.test(e.message);

/** For tests only. */
export function _reset(build?: Partial<typeof s>) { Object.assign(s, { latest: null, mismatch: false, work: false, jobs: 0, lastCheck: 0, reloading: false }, build); }
