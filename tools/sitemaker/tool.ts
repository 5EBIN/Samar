// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text (brief matching, icons, content routing, section-type matching). Layout choice
// stays with hand-written rules, the energy score, fingerprint diversity and the gates.
//
// Website maker (group 11, part 6), behind the `sitemaker` flag (lib/flags.ts) until it meets its gates. The engine is
// engines/sitegen (site.ts: the site tree and pages; pack.ts: the export). This file is the tool's pipeline: a site
// input in, the site out as one HTML file or a zip.
import { z } from 'zod';
import { checkInput, ToolError, type ToolDef } from '../types';
import { content, fileBase, type Img } from '@/engines/sitegen/gen';
import { packSite, readProductsCsv } from '@/engines/sitegen/pack';
import { renderSite, siteDesigns, SiteIn, type Built } from '@/engines/sitegen/site';

export const SiteOptions = z.object({
  site: SiteIn,
  /** Which of the home page options to build the site from (0-based). */
  pick: z.number().int().min(0).max(5).default(0),
}).strict();
export type SiteOptions = z.input<typeof SiteOptions>;
export type SiteMedia = { photos: Img[]; logo: Img | null };

/** Content for the site's input: the brief's own fields, the user's photos and logo. */
export const siteBase = (inp: z.infer<typeof SiteIn>, media: SiteMedia = { photos: [], logo: null }, hints?: Record<string, string | null>) =>
  content({ ...inp.brief, photos: media.photos, logo: media.logo, iconHints: hints });

/** The six home page options for a site, and the whole site for one of them. */
export function designs(inp: SiteIn, media?: SiteMedia, avoid?: ReadonlySet<string>, hints?: Record<string, string | null>) {
  const parsed = SiteIn.parse(inp);
  return siteDesigns(parsed, siteBase(parsed, media, hints), avoid);
}
export const build = (d: ReturnType<typeof designs>, pick: number): Built => renderSite(d, Math.min(pick, d.results.length - 1));

export const sitemaker: ToolDef<SiteOptions> = {
  id: 'sitemaker',
  engines: ['fflate', 'static-embed-lite', 'html-to-image'],
  accepts: ['.csv', 'text/csv'],
  limits: { maxBytes: 1048576, maxFiles: 1 },
  optionsSchema: SiteOptions as unknown as z.ZodType<SiteOptions>,
  /** A site input (and, optionally, a products CSV) in; the site out: one HTML file for a one-page site, else a zip. */
  async pipeline(_ctx, files, opts) {
    checkInput(this, files);
    const o = SiteOptions.parse(opts);
    let site = o.site;
    if (files[0]) {
      const { products } = readProductsCsv(new TextDecoder().decode(files[0].bytes), site.products);
      site = { ...site, products };
    }
    const d = designs(site);
    if (!d.results.length) throw new ToolError('No site could be made from this brief.');
    const b = build(d, o.pick);
    const out = packSite(b, fileBase(site.brief.name));
    return {
      files: [{ name: out.name, type: out.kind === 'zip' ? 'application/zip' : 'text/html', bytes: out.bytes }],
      message: `${b.pages.length} ${b.pages.length === 1 ? 'page' : 'pages'} made from option ${Math.min(o.pick, d.results.length - 1) + 1}.`,
      kind: 'ok',
      stats: { pages: b.pages.length, products: b.content.items.length },
    };
  },
};
