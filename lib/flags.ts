// Feature flags (Sebin, 2026-12-15). Website maker stays hidden until it meets its gates: while `sitemaker` is off it is
// not in the catalogue, sitemap, Featured or llms.txt, and its 95% placement-precision gate only reports.
import flagsJson from '@/manifest/flags.json';

export const flags = { sitemaker: flagsJson.sitemaker === true } as const;
/** Ids and words that mark the Website maker anywhere on the public site. */
export const SITEMAKER_MARKS = [/website[ -]?maker/i, /sitemaker/i] as const;
