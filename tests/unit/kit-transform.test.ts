import { describe, expect, it } from 'vitest';
import { extractCss, hardenRuntime, mapHashLinks, regexWorkerSource, stripDesignNotes, TO_CSV_GUARDED } from '../../kit/lib/transform.mjs';
import { read } from '../helpers';

const LOADER = "s.src=ov||(p.startsWith('npm:')?'https://cdn.jsdelivr.net/npm/'+p.slice(4):'https://cdnjs.cloudflare.com/ajax/libs/'+p);";
const WORKER = "x||'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'";
const FREEZE = 'if (window.__LK_ASSETS) Object.freeze(window.__LK_ASSETS);';
const REGEX = "const code='onmessage=e=>{postMessage(1)}';new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})))";
const CSV = `const toCSV=rows=>rows.map(r=>r.map(c=>/[",\\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c).join(',')).join('\\n');`;
const SAMPLE = [LOADER, WORKER, FREEZE, REGEX, CSV, '<textarea>https://orchideai.com</textarea>'].join('\n');

describe('hardenRuntime', () => {
  const out = hardenRuntime(SAMPLE);
  it('removes every CDN fallback', () => {
    expect(out).not.toMatch(/cdnjs|jsdelivr/);
    expect(out).toContain("Engine not self-hosted");
  });
  it('makes __LK_ASSETS frozen, non-writable and non-configurable', () => {
    expect(out).toContain("Object.defineProperty(window, '__LK_ASSETS', { value: a, writable: false, configurable: false })");
  });
  it('loads the regex tester worker from a same-origin file, not a blob: URL', () => {
    expect(out).toContain("new Worker('/legacy/regex-worker.js')");
    expect(out).not.toContain('createObjectURL(new Blob([code]');
    expect(regexWorkerSource(SAMPLE)).toContain('onmessage=e=>{postMessage(1)}');
  });
  it('guards the shared CSV writer and drops the other company URL', () => {
    expect(out).toContain(TO_CSV_GUARDED);
    expect(out).toContain('>https://example.com</textarea>');
  });
  it('throws when the demo changes and a fix point disappears', () => {
    expect(() => hardenRuntime(SAMPLE.replace(LOADER, ''))).toThrow(/CDN fallback/);
    expect(() => hardenRuntime(SAMPLE.replace(CSV, ''))).toThrow(/toCSV/);
  });
});

describe('the committed legacy runtime', () => {
  const rt = read('legacy/legacy-runtime.js');
  it('has no CDN, blob: worker or unguarded toCSV left', () => {
    expect(rt).not.toMatch(/cdnjs\.cloudflare|cdn\.jsdelivr|unpkg\.com/);
    expect(rt).not.toContain("URL.createObjectURL(new Blob([code],{type:'text/javascript'}))");
    expect(rt).toContain('const csvCell=');
  });
  it('ships the regex worker file that the runtime loads', () => {
    expect(read('legacy/regex-worker.js')).toContain(regexWorkerSource(rt).split('\n')[1]);
  });
});

describe('extractCss and mapHashLinks', () => {
  it('ignores <style> inside scripts and drops the design notes', () => {
    const html = '<style>/* VOICE: x */\n.a{color:red}</style><script>const t=`<style>.evil{}</style>`</script>';
    expect(extractCss(html).trim()).toBe('.a{color:red}');
    expect(stripDesignNotes('/* VOICE notes */ .b{}').trim()).toBe('.b{}');
  });
  it('maps known #ids to routes and throws on unknown ones', () => {
    expect(mapHashLinks('<a href="#pdfmerge">x</a>', { pdfmerge: '/pdf/merge-pdf' })).toBe('<a href="/pdf/merge-pdf">x</a>');
    expect(() => mapHashLinks('<a href="#nope">x</a>', {})).toThrow(/nope/);
  });
});
