// Renders export.html, the React build and the Vue build of every page; compares the page DOM and pixels.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

const OUT = '/tmp/proto';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const srv = createServer((q, r) => {
  let p = join(OUT, decodeURIComponent(q.url.split('?')[0]));
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); r.end(readFileSync(p));
}).listen(0);
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
// Export pages use file:// font URLs; give the built pages the same by loading fonts the same way (CSS is identical).
const norm = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').trim();
const res = [];
for (const id of readdirSync(OUT).filter(d => existsSync(join(OUT, d, 'react/dist')))) {
  for (const w of [1280, 390]) {
    const shots = {}, doms = {}, alerts = {};
    for (const [k, url] of [['html', `${base}/${id}/export.html`], ['react', `${base}/${id}/react/dist/`], ['vue', `${base}/${id}/vue/dist/`]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
      const pg = await ctx.newPage();
      alerts[k] = 0; pg.on('dialog', d => { alerts[k]++; d.dismiss(); });
      await pg.goto(url); await pg.waitForSelector('.pg'); await pg.evaluate(() => document.fonts.ready);
      await pg.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
      await pg.waitForTimeout(150);
      doms[k] = norm(await pg.$eval('.pg', e => e.outerHTML));
      shots[k] = PNG.sync.read(await pg.screenshot({ fullPage: true }));
      await ctx.close();
    }
    const cmp = k => {
      const a = shots.html, b = shots[k];
      if (a.width !== b.width || a.height !== b.height) return { sizeMismatch: `${a.width}x${a.height} vs ${b.width}x${b.height}` };
      const diff = pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.1 });
      return { diffPct: +(100 * diff / (a.width * a.height)).toFixed(4) };
    };
    res.push({ id, w, react: { domEqual: doms.react === doms.html, ...cmp('react') }, vue: { domEqual: doms.vue === doms.html, ...cmp('vue') }, alerts,
      firstDomDiff: doms.vue === doms.html ? null : (() => { const a = doms.html, b = doms.vue; let i = 0; while (a[i] === b[i]) i++; return [a.slice(i - 60, i + 80), b.slice(i - 60, i + 80)]; })() });
  }
}
await browser.close(); srv.close();
writeFileSync(join(OUT, 'render.json'), JSON.stringify(res, null, 1));
const s = fw => ({ domEqual: res.filter(r => r[fw].domEqual).length, pixelIdentical: res.filter(r => r[fw].diffPct === 0).length, maxDiffPct: Math.max(...res.map(r => r[fw].diffPct ?? 100)), sizeMismatch: res.filter(r => r[fw].sizeMismatch).length });
console.log('renders', res.length, 'react', s('react'), 'vue', s('vue'), 'alerts', res.reduce((a, r) => a + r.alerts.html + r.alerts.react + r.alerts.vue, 0));
const d = res.find(r => r.firstDomDiff); if (d) console.log(d.id, d.firstDomDiff);
