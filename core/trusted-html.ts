// The only way the app puts HTML into the page. The Trusted Types default policy (public/tt-policy.js) refuses every
// raw HTML string, so each HTML write goes through DOMPurify's own policy here and arrives as TrustedHTML.
// On the server (static export) the string is returned unchanged: it was cleaned before it got here
// (guides at build by lib/content/render.ts, Markdown output by the dompurify engine).
import { CONTENT_ATTRS, CONTENT_TAGS } from '@/lib/content/allowed';
import { ATTRS as MD_ATTRS, TAGS as MD_TAGS } from '@/engines/dompurify/allowed';
import { stripHandlers } from '@/lib/strip-handlers';

export type HtmlProfile = 'content' | 'markdown';

// Second pass only: the first pass already prefixed ids (SANITIZE_NAMED_PROPS) and checked links and images,
// so this pass must not prefix again; it keeps the rel/target the first pass added to outside links.
const PROFILES: Record<HtmlProfile, Record<string, unknown>> = {
  content: { ALLOWED_TAGS: CONTENT_TAGS, ALLOWED_ATTR: CONTENT_ATTRS, ALLOW_DATA_ATTR: false },
  markdown: { ALLOWED_TAGS: MD_TAGS, ALLOWED_ATTR: [...MD_ATTRS, 'rel', 'target'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false },
};

type Purify = { isSupported?: boolean; sanitize(dirty: string, cfg: Record<string, unknown>): unknown };

/** Cleans `html` with the profile's allow-list and returns TrustedHTML in the browser (a string where Trusted Types is absent). */
export function trustedHtml(html: string, profile: HtmlProfile): string {
  if (typeof window === 'undefined') return html;
  const p = (window as unknown as { DOMPurify?: Purify }).DOMPurify;
  if (!p?.isSupported) return '';
  // React passes the TrustedHTML object straight to innerHTML; the cast keeps React's string typing.
  // The HTML is already clean; taking handlers out of the text again means no parser in the page ever builds one
  // (each would be a CSP violation report even though nothing runs).
  return p.sanitize(stripHandlers(html).html, { ...PROFILES[profile], RETURN_TRUSTED_TYPE: true }) as string;
}
