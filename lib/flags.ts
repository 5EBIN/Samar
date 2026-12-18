// Feature flags (Sebin, 2026-12-15). Website maker stays hidden until it meets its gates: while `sitemaker` is off it is
// not in the catalogue, sitemap, Featured or llms.txt, and its 95% placement-precision gate only reports.
// A test build can turn a flag on with NEXT_PUBLIC_LK_PREVIEW_FLAGS=sitemaker, so the browser suite can reach the tool;
// postbuild-check refuses a production build made that way.
import flagsJson from '@/manifest/flags.json';

const preview = (process.env.NEXT_PUBLIC_LK_PREVIEW_FLAGS ?? '').split(',').map(s => s.trim()).filter(Boolean);
export const flags = {
  sitemaker: flagsJson.sitemaker === true || preview.includes('sitemaker'), slides: flagsJson.slides === true || preview.includes('slides'),
  /** Answer box in Search your files (Sebin's 12-16 plan, part 4): a label plus a span copied from the files, or "Not found". */
  ragAnswer: flagsJson['rag-answer'] === true || preview.includes('rag-answer'),
} as const;
/** Flags that only the manifest turns on (the gates re-arm with these, never with a preview build). */
export const shippedFlags = { sitemaker: flagsJson.sitemaker === true, slides: flagsJson.slides === true, ragAnswer: flagsJson['rag-answer'] === true } as const;
/** Tools behind a flag: off in the manifest, shown (as a preview) when their flag is on. */
export const FLAG_TOOLS: Readonly<Record<string, keyof typeof flags>> = { sitemaker: 'sitemaker', slides: 'slides' };
/** Ids and words that mark the Slide maker anywhere on the public site (Sebin, 2026-12-17: built before the Website maker,
 * off until finished). */
export const SLIDES_MARKS = [/slide[ -]?maker/i] as const;
/** Ids and words that mark the Website maker anywhere on the public site. */
export const SITEMAKER_MARKS = [/website[ -]?maker/i, /sitemaker/i] as const;
