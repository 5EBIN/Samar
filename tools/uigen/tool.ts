// STANDING RULE (Sebin, 2026-12-15): no model, blink or any other, ever scores, ranks or compares layouts or design
// candidates. Models only read text (brief matching, icons, content routing, section-type matching). Layout choice
// stays with hand-written rules, the energy score, fingerprint diversity and the gates.
// The brief and generation live in engines/sitegen/landing.ts (group 11 part 6A), shared with the Website maker.
import { checkInput, ToolError, type ToolDef } from '../types';
import { exportDoc, fileBase, type CsvContent } from '@/engines/sitegen/gen';
import { applyCsv, generate, Options } from '@/engines/sitegen/landing';

export * from '@/engines/sitegen/landing';

export const uigen: ToolDef<Options> = {
  id: 'uigen',
  engines: ['html-to-image', 'static-embed'],
  accepts: ['.csv', 'text/csv'],
  limits: { maxBytes: 1048576, maxFiles: 1 },
  optionsSchema: Options,
  /** A brief (and, optionally, a content CSV) in, the chosen page as one HTML file out. The page adds the
   * embedded fonts and the PNG export, which need the browser. */
  async pipeline(_ctx, files, opts) {
    checkInput(this, files);
    let o = Options.parse(opts), extra: CsvContent | undefined;
    if (files[0]) ({ opts: o, extra } = applyCsv(o, new TextDecoder().decode(files[0].bytes)));
    const g = generate(o, extra);
    const r = g.results[o.pick];
    if (!r) throw new ToolError('No page could be made from this brief.');
    return {
      files: [{ name: fileBase(o.name) + '-page.html', type: 'text/html', bytes: new TextEncoder().encode(exportDoc(g.content, r.page)) }],
      message: `${g.results.length} pages made. Saved option ${o.pick + 1}.`,
      kind: 'ok',
      stats: { pages: g.results.length, sections: r.cand.secs.length },
    };
  },
};
