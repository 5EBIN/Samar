import { useSyncExternalStore } from 'react';

const noop = () => () => {};

/**
 * False while the server prerenders and while React hydrates, true after.
 * Use it to show values that differ per visit (random salts, timings), so the
 * prerendered HTML matches the first client render. A mismatch makes React
 * re-render the page from scratch, and under Trusted Types Next's fallback for
 * that is blocked, which leaves the page blank.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(noop, () => true, () => false);
}
