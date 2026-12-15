// Website maker search details (group 11, part 6G).
import { describe, expect, it } from 'vitest';
import { content } from '@/engines/sitegen/gen';
import { cut, ldDays, ldJson, ldTimes, localBusiness, pageDescription, pageTitle, robots, sitemap } from '@/engines/sitegen/seo';
import { renderSite, siteDesigns, siteDoc, siteFiles } from '@/engines/sitegen/site';
import { CAFE, CLINIC } from '../../fixtures/uigen-full-briefs';

const C = content({ ...CLINIC.opts, extra: CLINIC.extra });
describe('titles and descriptions come from the user\'s words', () => {
  it('cut at a word', () => { expect(cut('one two three four', 12)).toBe('one two…'); expect(cut('short', 12)).toBe('short'); });
  it('home title is name and tagline; inner pages page and name', () => {
    expect(pageTitle(C, null)).toBe('Palm Grove Family Clinic – Same-day doctors for the whole…');
    expect(pageTitle(C, 'FAQ')).toBe('FAQ – Palm Grove Family Clinic');
  });
  it('description: first own sentence that fits, else joined, else the subheading', () => {
    expect(pageDescription(C, ['Short.', 'Families, older patients and anyone who needs a doctor today.'])).toBe('Families, older patients and anyone who needs a doctor today.');
    expect(pageDescription(C, [])).toBe(C.sub);
  });
  it('every description in a built site is the user\'s text (a sentence of it, or a cut of it)', () => {
    for (const b of [CLINIC, CAFE]) {
      const c = content({ ...b.opts, extra: b.extra }), s = renderSite(siteDesigns({ brief: b.opts, privacy: true }, c), 0);
      const words = JSON.stringify(c).toLowerCase();
      for (const pg of s.pages) {
        expect(pg.meta.description.length).toBeLessThanOrEqual(155);
        expect(words, pg.slug).toContain(pg.meta.description.replace(/…$/, '').slice(0, 30).toLowerCase());
      }
      expect(new Set(s.pages.map(p => p.meta.title)).size).toBe(s.pages.length);
    }
  });
});
describe('schema.org record', () => {
  it('days and times read by rule; null when unsure', () => {
    expect(ldDays('Sat–Thu')).toBe('Sa-Th'); expect(ldDays('Every day')).toBe('Mo-Su'); expect(ldDays('Mon, Wed & Fri')).toBe('Mo,We,Fr');
    expect(ldDays('Holidays')).toBeNull();
    expect(ldTimes('8 am – 9 pm')).toBe('08:00-21:00'); expect(ldTimes('12 pm – 11 pm')).toBe('12:00-23:00'); expect(ldTimes('07:30-18:00')).toBe('07:30-18:00');
    expect(ldTimes('8 – 9')).toBeNull(); expect(ldTimes('by appointment')).toBeNull();
  });
  it('only facts the user entered; never a rating or a review', () => {
    const ld = localBusiness(C, null);
    expect(ld).toMatchObject({ '@type': 'MedicalClinic', name: 'Palm Grove Family Clinic', telephone: '+97145550142', email: 'hello@palmgrove.example',
      address: { '@type': 'PostalAddress', streetAddress: '14 Al Wasl Road', addressLocality: 'Al Wasl' }, openingHours: ['Sa-Th 08:00-21:00', 'Fr 14:00-21:00'] });
    const j = JSON.stringify(ld);
    expect(j).not.toMatch(/Rating|Review|4\.8/);
    expect(ld).not.toHaveProperty('url');
  });
  it('hours left out when any row is unclear', () => expect(localBusiness({ ...C, hours: [...C.hours, ['Holidays', 'closed']] }, null)).not.toHaveProperty('openingHours'));
  it('JSON in the page cannot close its element', () => expect(ldJson({ a: '</script><b>&' })).toBe('{"a":"\\u003c/script\\u003e\\u003cb\\u003e\\u0026"}'));
  it('home page carries it; other pages do not', () => {
    const s = renderSite(siteDesigns({ brief: CLINIC.opts }, C), 0);
    expect(siteDoc(s, s.pages[0]!)).toContain('<script type="application/ld+json">{"@context":"https://schema.org","@type":"MedicalClinic"');
    expect(siteDoc(s, s.pages[1]!)).not.toContain('ld+json');
  });
});
describe('sitemap and robots', () => {
  it('robots always; sitemap and canonical only with the site address', () => {
    const s0 = renderSite(siteDesigns({ brief: CLINIC.opts }, C), 0);
    expect(siteFiles(s0)).toEqual({ 'robots.txt': 'User-agent: *\nAllow: /\n' });
    expect(siteDoc(s0, s0.pages[0]!)).not.toContain('canonical');
    const s = renderSite(siteDesigns({ brief: CLINIC.opts, url: 'https://palmgrove.example' }, C), 0);
    const f = siteFiles(s);
    expect(f['robots.txt']).toBe('User-agent: *\nAllow: /\nSitemap: https://palmgrove.example/sitemap.xml\n');
    expect(f['sitemap.xml']).toContain('<loc>https://palmgrove.example/</loc>');
    expect(f['sitemap.xml']).toContain('<loc>https://palmgrove.example/faq.html</loc>');
    expect(siteDoc(s, s.pages[2]!)).toContain('<link rel="canonical" href="https://palmgrove.example/faq.html">');
  });
  it('sitemap escapes', () => expect(sitemap('https://a.example/x&y', ['index.html'])).toContain('x&amp;y'));
  it('robots without address', () => expect(robots(null)).not.toContain('Sitemap'));
});
