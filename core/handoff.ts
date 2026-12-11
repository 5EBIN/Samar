'use client';
// Cross-tool handoff (HANDOFF §4.4): in memory only, never in the URL.
import { accepts } from '@/tools/types';

type Hand = { file?: File; text?: string };
let hand: Hand | null = null;

export const putHand = (h: Hand) => { hand = h; };
/** Takes a handed file if it matches one of the accepted types or extensions; leaves it otherwise. */
export function takeHandFile(accept: string[]): File | null {
  if (hand?.file && accepts(accept, hand.file)) { const f = hand.file; hand = null; return f; }
  return null;
}
export function takeHandText(): string | null {
  if (hand?.text != null) { const t = hand.text; hand = null; return t; }
  return null;
}
/** For the legacy bridge: hands whatever is pending to the legacy runtime. */
export function drainHand(): Hand | null { const h = hand; hand = null; return h; }
