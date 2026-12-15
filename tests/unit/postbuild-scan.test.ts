import { describe, expect, it } from 'vitest';
import { foreignHosts, previewProblems, unsafePdfCalls, scan, INLINE_SCRIPT_HASHES, THIRD_PARTY_ALLOW } from '../../scripts/postbuild-check.mjs';

describe('build-output scan', () => {
  it('has no runtime allow-list and no allowed inline scripts', () => {
    expect(Object.keys(THIRD_PARTY_ALLOW)).toEqual([]);
    expect(INLINE_SCRIPT_HASHES.size).toBe(0);
  });
  it('finds other hosts in HTML attributes', () => {
    expect(foreignHosts('/a.html', '<img src="https://evil.example/x"><a href="//cdn.example/y">', 'site.test')).toEqual(['evil.example', 'cdn.example']);
    expect(foreignHosts('/a.html', '<link rel="canonical" href="https://site.test/a"><a href="/b">', 'site.test')).toEqual([]);
  });
  it('finds other hosts in JavaScript loads and markup strings', () => {
    const js = `fetch("https://api.example/a");import('https://esm.example/m.js');new Worker("https://w.example/w.js");el.src='//img.example/p';x='<a href=\\"https://link.example\\">'`;
    expect(foreignHosts('/a.js', js, 'site.test').sort()).toEqual(['api.example', 'esm.example', 'img.example', 'link.example', 'w.example']);
  });
  it('does not mistake new URL("https://a") for CSS', () => {
    expect(foreignHosts('/a.js', 'new URL("https://a")', 'site.test')).toEqual([]);
    expect(foreignHosts('/a.css', '.a{background:url(https://evil.example/x)}', 'site.test')).toEqual(['evil.example']);
  });
  it('requires isEvalSupported:false on every getDocument call', () => {
    expect(unsafePdfCalls('/a.js', 'lib.getDocument({data:b,isEvalSupported:false})')).toEqual([]);
    expect(unsafePdfCalls('/a.js', 'lib.getDocument({data:b})')).toHaveLength(1);
    expect(unsafePdfCalls('/a.js', 'x({isEvalSupported:!0})')).toContain('isEvalSupported set to true');
  });
  it('accepts getDocument(x) only when x was just built with the forced flags as the last Object.assign argument', () => {
    const ok = 'let c=await j(),e=Object.assign({},b,{data:a,cMapPacked:!0},{isEvalSupported:!1,enableScripting:!1}),f=c.getDocument(e);';
    expect(unsafePdfCalls('/a.js', ok)).toEqual([]);
    expect(unsafePdfCalls('/a.js', ok.replace('getDocument(e)', 'getDocument(b)'))).toHaveLength(1);
    expect(unsafePdfCalls('/a.js', 'e=Object.assign({},{isEvalSupported:!1,enableScripting:!1},b),f=c.getDocument(e);')).toHaveLength(1);
    expect(unsafePdfCalls('/a.js', 'e=Object.assign({},b,{isEvalSupported:!1,enableScripting:!1});e=b;c.getDocument(e);')).toHaveLength(1);
    expect(unsafePdfCalls('/a.js', 'e=Object.assign({},b,{isEvalSupported:!1}),f=c.getDocument(e);')).toHaveLength(1);
  });
  it('rejects inline scripts and dynamic code', () => {
    const files = ['/out/a.html', '/out/b.js'];
    const text: Record<string, string> = { '/out/a.html': '<script>alert(1)</script>', '/out/b.js': 'eval("1")' };
    const problems = scan(files, (f: string) => text[f]!);
    expect(problems.some((p: string) => p.includes('inline script'))).toBe(true);
    expect(problems.some((p: string) => p.includes('dynamic code'))).toBe(true);
  });
  it('names Vercel\'s Toolbar when the build has it injected, and still fails', () => {
    const files = ['/out/a.html'];
    const text: Record<string, string> = { '/out/a.html': '<script src="https://vercel.live/_next-live/feedback/feedback.js" data-explicit-opt-in="true"></script><img src="https://evil.example/x">' };
    const problems: string[] = scan(files, (f: string) => text[f]!);
    expect(problems.some(p => p.includes('Vercel Toolbar injected — disable it in project settings') && p.includes('vercel.live'))).toBe(true);
    expect(problems.some(p => p.includes('URL to another host evil.example'))).toBe(true);
    expect(problems.filter(p => p.includes('URL to another host')).some(p => p.includes('vercel.live'))).toBe(false);
  });
});

describe('preview flags (Website maker flag, 2026-12-15)', () => {
  it('a production build with preview flags fails; a test build or a build without them passes', () => {
    expect(previewProblems({ NEXT_PUBLIC_LK_PREVIEW_FLAGS: 'sitemaker', NEXT_PUBLIC_SITE_URL: 'https://localkit.orchideai.com' })).toHaveLength(1);
    expect(previewProblems({ NEXT_PUBLIC_LK_PREVIEW_FLAGS: 'sitemaker', VERCEL_ENV: 'production' })).toHaveLength(1);
    expect(previewProblems({ NEXT_PUBLIC_LK_PREVIEW_FLAGS: 'sitemaker', NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:4173' })).toEqual([]);
    expect(previewProblems({ NEXT_PUBLIC_SITE_URL: 'https://localkit.orchideai.com' })).toEqual([]);
  });
});
