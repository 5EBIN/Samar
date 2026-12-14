// Shared helpers for the real-world test pass (Sebin, 2026-12-13): fixture paths, an off-host request check,
// step timings, Chromium memory, main-thread freezes and screenshots at 390 and 1280, written per test to
// test-results/real-world/results/*.json for scripts/real-world-report.mjs.
//
// Memory is the peak resident size of every Chromium process (pages, workers, GPU), read with `ps` for the process ids
// Chromium reports over CDP, as in the gate (tests/gate/measure.ts). It is exact only when one test runs at a time
// (`--workers=1`), which is how the report run is made; with more workers it over-counts.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test as base, type Browser, type Download, type Locator, type Page } from '@playwright/test';

export const RW = 'tests/fixtures/real-world';
export const web = (f: string) => path.join(RW, 'web', f);
export const made = (f: string) => path.join(RW, 'made', f);
export const large = (f: string) => path.join(RW, 'large', f);
export const OUT = 'test-results/real-world';
const SHOTS = path.join(OUT, 'screenshots');
const RESULTS = path.join(OUT, 'results');
const FILES = path.join(OUT, 'files');

/** The tool's own region (the guides section and Next's route announcer sit outside it). */
export const tool = (page: Page) => page.locator('#main > .page:not(.lk-after)');
/** Waits until the tool's UI has hydrated (<html data-tool-ready>) and the field is visible, before typing (12-14). */
export async function toolReady(page: Page, label: string) {
  await expect(page.locator('html[data-tool-ready]')).toBeAttached({ timeout: 30_000 });
  await expect(page.getByLabel(label)).toBeVisible();
}
/** A stat box by its exact label ("Matched" is not "Unmatched"). */
export const stat = (page: Page, label: string | RegExp) =>
  page.locator('.stat').filter({ has: page.locator('span', { hasText: typeof label === 'string' ? new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) : label }) });
export const sha256 = (b: Buffer | Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

/** peakMB: all Chromium processes; pageMB: the renderer processes only (the page and its workers), which is what a tool
 * itself uses; blockMs: the longest stretch the page's main thread could not run a timer (a freeze). */
export type Step = { name: string; kind: 'sample' | 'real' | 'edge' | 'mobile' | 'chain'; ms: number; peakMB?: number; pageMB?: number; blockMs?: number };
export type Result = {
  title: string; file: string; tool?: string; status?: string; error?: string;
  steps: Step[]; offHost: string[]; pageErrors: string[]; consoleErrors: string[];
  shots: { name: string; width: number; path: string }[]; notes: string[]; overflow: string[];
};

function rssMB(pids: number[]): number {
  if (!pids.length) return 0;
  try {
    const out = execFileSync('ps', ['-o', 'rss=', '-p', pids.join(',')], { encoding: 'utf8' });
    return out.split('\n').map(s => Number(s.trim())).filter(n => n > 0).reduce((a, b) => a + b, 0) / 1024;
  } catch { return 0; }
}

// Counts the longest time the main thread did not run a 50 ms timer: a page that freezes shows a long gap.
const HEARTBEAT = `(() => { if (window.__lkHb) return; window.__lkHb = { gap: 0, last: performance.now() };
  setInterval(() => { const n = performance.now(), h = window.__lkHb; h.gap = Math.max(h.gap, n - h.last - 50); h.last = n; }, 50); })();`;

export class Recorder {
  r: Result;
  private pids: (() => Promise<{ id: number; type: string }[]>) | null = null;
  constructor(public page: Page, private browser: Browser, title: string, file: string) {
    this.r = { title, file, steps: [], offHost: [], pageErrors: [], consoleErrors: [], shots: [], notes: [], overflow: [] };
  }
  async init(baseURL: string) {
    const origin = new URL(baseURL).origin;
    this.page.context().on('request', q => {
      const u = new URL(q.url());
      if (!['blob:', 'data:'].includes(u.protocol) && u.origin !== origin) this.r.offHost.push(q.url());
    });
    this.page.on('pageerror', e => this.r.pageErrors.push(e.message));
    this.page.on('console', m => { if (m.type() === 'error') this.r.consoleErrors.push(m.text().slice(0, 300)); });
    await this.page.addInitScript(HEARTBEAT);
    try {
      const cdp = await this.browser.newBrowserCDPSession();
      this.pids = async () => ((await cdp.send('SystemInfo.getProcessInfo')) as { processInfo: { id: number; type: string }[] }).processInfo.filter(p => p.id > 0);
      await this.pids();
    } catch { this.pids = null; this.r.notes.push('Memory not measured: this Chromium does not report its processes.'); }
  }
  note(s: string) { this.r.notes.push(s); }
  /** Runs fn as a named step: time, peak memory of all Chromium processes, and the longest main-thread freeze. */
  async step<T>(name: string, kind: Step['kind'], fn: () => Promise<T>): Promise<T> {
    await this.page.evaluate(() => { const h = (window as unknown as { __lkHb?: { gap: number; last: number } }).__lkHb; if (h) { h.gap = 0; h.last = performance.now(); } }).catch(() => {});
    let peak = 0, pagePeak = 0, done = false;
    const sampler = this.pids ? (async () => {
      while (!done) {
        const ps = await this.pids!().catch(() => []);
        peak = Math.max(peak, rssMB(ps.map(p => p.id)));
        pagePeak = Math.max(pagePeak, rssMB(ps.filter(p => p.type === 'renderer').map(p => p.id)));
        await new Promise(r => setTimeout(r, 200));
      }
    })() : null;
    const t0 = performance.now();
    try { return await fn(); }
    finally {
      const ms = Math.round(performance.now() - t0);
      done = true; await sampler;
      const blockMs = await this.page.evaluate(() => Math.round((window as unknown as { __lkHb?: { gap: number } }).__lkHb?.gap ?? 0)).catch(() => undefined);
      this.r.steps.push({ name, kind, ms, ...(this.pids ? { peakMB: Math.round(peak), pageMB: Math.round(pagePeak) } : {}), ...(blockMs != null ? { blockMs } : {}) });
    }
  }
  /** Screenshots of the tool region at 390 and 1280 wide, and a check that nothing makes the page scroll sideways. */
  async shots(name: string, region: Locator = tool(this.page), widths = [390, 1280]) {
    fs.mkdirSync(SHOTS, { recursive: true });
    const keep = this.page.viewportSize();
    for (const w of widths) {
      await this.page.setViewportSize({ width: w, height: w < 600 ? 844 : 900 });
      await this.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await this.overflow(`${name} at ${w}`);
      const p = path.join(SHOTS, `${slug(name)}-${w}.jpg`);
      const box = await region.boundingBox();
      if (box) {
        const top = Math.max(0, box.y + (await this.page.evaluate(() => scrollY)));
        await this.page.screenshot({ path: p, type: 'jpeg', quality: 70, fullPage: true, clip: { x: 0, y: top, width: w, height: Math.min(box.height, 3200) } });
      } else await this.page.screenshot({ path: p, type: 'jpeg', quality: 70 });
      this.r.shots.push({ name, width: w, path: p });
    }
    if (keep) await this.page.setViewportSize(keep);
  }
  /** Records anything wider than the window; tests assert on the result. */
  async overflow(label: string) {
    const o = await this.page.evaluate(() => {
      const W = document.documentElement.clientWidth, out: string[] = [];
      if (document.documentElement.scrollWidth > W + 1) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${W})`);
      return out;
    });
    for (const x of o) this.r.overflow.push(`${label}: ${x}`);
    return o;
  }
  async download(click: () => Promise<unknown>, timeout = 120_000): Promise<{ name: string; path: string; bytes: Buffer }> {
    const [d] = await Promise.all([this.page.waitForEvent('download', { timeout }), click()]) as [Download, unknown];
    const dir = path.join(FILES, slug(this.r.title));
    fs.mkdirSync(dir, { recursive: true });
    const p = path.join(dir, d.suggestedFilename());
    await d.saveAs(p);
    return { name: d.suggestedFilename(), path: p, bytes: fs.readFileSync(p) };
  }
  save() {
    fs.mkdirSync(RESULTS, { recursive: true });
    fs.writeFileSync(path.join(RESULTS, `${slug(this.r.file)}--${slug(this.r.title)}.json`), JSON.stringify(this.r, null, 2) + '\n');
  }
}

export const test = base.extend<{ rec: Recorder }>({
  rec: async ({ page, browser, baseURL }, use, info) => {
    const rec = new Recorder(page, browser, info.title, path.basename(info.file));
    await rec.init(baseURL!);
    await use(rec);
    rec.r.status = info.status;
    if (info.error?.message) rec.r.error = info.error.message.replace(/\x1b\[[0-9;]*m/g, '').slice(0, 1500);
    rec.save();
    // Zero requests to other hosts during every test (Sebin, 2026-12-13).
    expect(rec.r.offHost, 'requests to other hosts').toEqual([]);
  },
});
export { expect };

/** Text of every page of a PDF (pdf.js in Node), for checking what a step kept or removed. */
export async function pdfText(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    out.push(c.items.map(x => ('str' in x ? x.str : '')).join(' ').replace(/\s+/g, ' ').trim());
  }
  await doc.cleanup();
  return out;
}
export async function pdfInfo(bytes: Uint8Array) {
  const { PDFDocument } = await import('pdf-lib');
  const d = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return { pages: d.getPageCount(), rotations: d.getPages().map(p => p.getRotation().angle), sizes: d.getPages().map(p => p.getSize()) };
}
/** All bytes of a PDF with its deflated streams inflated, lower-cased with spaces removed: to show a phrase is gone. */
export async function pdfAllText(bytes: Buffer): Promise<string> {
  const zlib = await import('node:zlib'), raw = bytes.toString('latin1'), parts = [raw];
  for (const m of raw.matchAll(/stream\r?\n/g)) { const st = m.index + m[0].length, en = raw.indexOf('endstream', st); try { parts.push(zlib.inflateSync(bytes.subarray(st, en)).toString('latin1')); } catch { /* not deflated */ } }
  return parts.join('').replace(/\s+/g, '').toLowerCase();
}
/** True if a JPEG or PNG carries EXIF, XMP or a GPS block. */
export function hasPhotoMetadata(b: Buffer) {
  const s = b.toString('latin1');
  return /Exif\0\0|http:\/\/ns\.adobe\.com\/xap|eXIf|GPSInfo/.test(s);
}
/** Waits for the file name to show in a drop zone (the tool has read the file). */
export async function dropped(page: Page, file: string | string[]) {
  await hydrated(page);
  await page.locator('input[type=file]').first().setInputFiles(file);
}

/** Waits until React has attached its handlers to the page's first file input. A file picked before that is ignored
 * (the page has not started yet); no person can pick one that fast, but a test can, so the tests wait. Listed under
 * findings in the report, with the time it takes. */
export async function hydrated(page: Page, sel = 'input[type=file]') {
  await page.waitForFunction(s => { const i = document.querySelector(s); return !!i && Object.keys(i).some(k => k.startsWith('__reactProps')); }, sel, { timeout: 30_000 });
}

/** Puts long text into a text box the way React sees a change (the value setter, then an input event). Playwright's
 * fill types through the browser's editing command, which here takes about 9 s for 2,800 lines in any text box, the
 * page's or a bare one; that is the browser's cost, not the tool's, so long text goes in this way and the report notes
 * the paste cost once. */
export async function setText(target: Locator, text: string) {
  await target.evaluate((el, t) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, t);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);
}
