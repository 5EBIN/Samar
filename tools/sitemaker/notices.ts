// Licence notices for the Website maker's exports (round 12, parts 2 and 3): the fonts' (SIL OFL 1.1) and, when a page
// uses icons, Lucide's (ISC). Loaded only when an export is made, so the font licence texts stay out of the page's code.
import { FONT_LICENCES } from '@/engines/sitegen/font-licences';
import { iconNotice } from '@/engines/sitegen/gen';
import { LUCIDE_NOTICE, LUCIDE_VERSION } from '@/engines/sitegen/icon-data';
import type { Built } from '@/engines/sitegen/site';
import { SAMPLE_PHOTO_NOTE, SAMPLE_SRCS } from './cafe-sample';
import { toHtml } from '@/engines/sitegen/vdom';

export function siteNotices(b: Built, families: readonly string[], where: string): string[] {
  const out = [...new Set(families)].sort().map(f => `Font: ${f} (${where})\n\n${FONT_LICENCES[f] ?? 'SIL Open Font License 1.1'}`);
  if (b.pages.some(pg => iconNotice(toHtml(pg.page.tree)))) out.push(`Icons: Lucide ${LUCIDE_VERSION} (https://lucide.dev)\n\n${LUCIDE_NOTICE}`);
  if (hasSamplePhotos(b)) out.push(`Photos\n\n${SAMPLE_PHOTO_NOTE} Credits: the Licences page of the site you made this on, under "Sample café photos".`);
  return out;
}

/** True when the site still holds a photo from the Website maker's sample. */
export function hasSamplePhotos(b: Built): boolean {
  const c = b.content;
  return [c.img, ...c.gallery, ...c.items.map(x => x.img)].some(x => !!x && SAMPLE_SRCS.has(x.src));
}
