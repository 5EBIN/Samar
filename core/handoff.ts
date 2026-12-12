'use client';
// Cross-tool handoff (HANDOFF §4.4): in memory only, never in the URL.
import { accepts } from '@/tools/types';

/** prompt opens the prompt library on a template (id) or a search (q), as the demo's ATS and home search did. */
type Hand = { file?: File; text?: string; prompt?: { id?: string; q?: string } };
let hand: Hand | null = null;

export const putHand = (h: Hand) => { hand = h; };
/** Takes a handed file if it matches one of the accepted types or extensions; leaves it otherwise. */
export function takeHandFile(accept: string[]): File | null {
  if (hand?.file && accepts(accept, hand.file)) { const f = hand.file; hand = null; return f; }
  return null;
}
/** Takes a handed file of any type (for tools that accept anything, like ZIP create). */
export function takeHandAnyFile(): File | null {
  if (hand?.file) { const f = hand.file; hand = null; return f; }
  return null;
}
export function takeHandText(): string | null {
  if (hand?.text != null) { const t = hand.text; hand = null; return t; }
  return null;
}
export function takeHandPrompt(): { id?: string; q?: string } | null {
  if (hand?.prompt) { const p = hand.prompt; hand = null; return p; }
  return null;
}
/** For the legacy bridge: hands whatever is pending to the legacy runtime. */
export function drainHand(): Hand | null { const h = hand; hand = null; return h; }
