// OCR is also in Featured (Sebin, 2026-12-15): it shows in the home page's Featured row and keeps its PDF category,
// address and place, and llms.txt and the sitemap list it once. The Website maker and the Slide maker join it
// (Sebin, 2026-12-18), and the sidebar's Featured group lists the same tools as the home page's row.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { featuredTools, toolById, toolsIn } from '@/lib/registry';

describe('Featured row', () => {
  it('holds the Featured tools first, then OCR', () => {
    const ids = featuredTools.map(t => t.id);
    expect(ids.slice(0, toolsIn('Featured').length)).toEqual(toolsIn('Featured').map(t => t.id));
    expect(ids).toContain('ocr');
    for (const id of ['sitemaker', 'slides'].filter(x => toolById(x))) expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("the sidebar's Featured group also lists the tools marked featured", () => {
    expect(fs.readFileSync('components/Shell.tsx', 'utf8')).toMatch(/x\.category === c \|\| \(c === 'Featured' && x\.featured\)/);
    expect(fs.readFileSync('app/layout.tsx', 'utf8')).toMatch(/\.\.\.\(t\.featured \? \{ featured: true \} : \{\}\)/);
  });
  it('OCR keeps its own category and address', () => {
    const t = toolById('ocr')!;
    expect(t.category).toBe('PDF');
    expect(t.route).toBe('/pdf/ocr-image-or-scan-to-text');
    expect(toolsIn('PDF').map(x => x.id)).toContain('ocr');
    expect(toolsIn('Featured').map(x => x.id)).not.toContain('ocr');
  });
  it('the home page draws the Featured row from featuredTools', () => {
    expect(fs.readFileSync('app/page.tsx', 'utf8')).toMatch(/featuredTools\.map\(t => <FeatureCard/);
  });
});
