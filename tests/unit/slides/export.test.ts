import fs from 'node:fs';
import { unzipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { layoutDeck, makeLook } from '@/tools/slides/deck';
import { toPdf, toPptx, toPptxZip } from '@/tools/slides/export';
import { woffToSfnt } from '@/tools/slides/fonts';
import { parseMarkdown, typedSlides } from '@/tools/slides/outline';

// The vendored font files, read from public/ as the browser reads them from this origin.
const get = async (url: string) => new Uint8Array(fs.readFileSync('public' + url));
const DOC = fs.readFileSync('docs/slide-maker.md', 'utf8');
const OUTLINE = /## 4\. Outline format[\s\S]*?```\n([\s\S]*?)```/.exec(DOC)![1]!;
const slides = typedSlides(parseMarkdown(OUTLINE + '\n## Łódź café\n- Zażółć gęślą jaźń\n> Say hello & thank the team <3\n'));
const decks = ['minimal', 'editorial'].map(f => layoutDeck(slides, makeLook(f as never, { seed: 't' })));
const o = { title: 'Test deck', get };

describe('slide maker exports', () => {
  it('WOFF unpacks to a valid sfnt', () => {
    const f = woffToSfnt(new Uint8Array(fs.readFileSync('node_modules/@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff')));
    expect(new DataView(f.buffer).getUint32(0)).toBe(0x00010000);
  });
  it('PDF: one page per slide at 16:9, fonts embedded, byte-identical twice', async () => {
    for (const d of decks) {
      const a = await toPdf(d, o), b = await toPdf(d, o);
      expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
      const doc = await PDFDocument.load(a);
      expect(doc.getPageCount()).toBe(d.slides.length);
      expect(doc.getPage(0).getSize()).toEqual({ width: 960, height: 540 });
      const txt = Buffer.from(a).toString('latin1');
      expect(txt).toMatch(/\/FontFile2/);
      expect(txt).not.toMatch(/\/Helvetica/);
    }
  }, 60_000);
  it('.pptx: one slide per slide, notes, named fonts, byte-identical twice', async () => {
    const d = decks[0]!;
    const a = await toPptx(d, o), b = await toPptx(d, o);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const z = unzipSync(a), names = Object.keys(z);
    expect(names[0]).toBe('[Content_Types].xml');
    expect(names.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(d.slides.length);
    const xml = names.filter(n => n.startsWith('ppt/slides/slide')).map(n => new TextDecoder().decode(z[n])).join('');
    expect(xml).toContain('typeface="DM Sans"');
    expect(xml).toContain('Zażółć');
    // The landing-page artwork as custom shapes (no clip in PowerPoint: outlines arrive already cropped).
    expect(xml).toContain('<a:custGeom>');
    const notes = names.filter(n => n.startsWith('ppt/notesSlides/notesSlide')).map(n => new TextDecoder().decode(z[n])).join('');
    const said = d.slides.flatMap(s => s.notes);
    expect(said.length).toBeGreaterThan(0);
    expect(notes).toContain('Say hello &amp; thank the team &lt;3');
  }, 60_000);
  it('.pptx zip carries the deck, TTF fonts, LICENSE.txt and NOTICE.txt', async () => {
    const z = unzipSync(await toPptxZip(decks[1]!, o, 'deck'));
    expect(Object.keys(z)).toEqual(expect.arrayContaining(['deck.pptx', 'LICENSE.txt', 'NOTICE.txt']));
    expect(Object.keys(z).filter(n => n.endsWith('.ttf')).length).toBeGreaterThanOrEqual(2);
    expect(new TextDecoder().decode(z['NOTICE.txt'])).toMatch(/SIL OPEN FONT LICENSE/i);
  }, 60_000);
});
