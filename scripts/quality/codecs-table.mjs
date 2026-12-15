// Turns docs/quality/codecs.json into docs/quality/codecs.md: size at SSIM ≥ 0.98 per encoder, encode time, PNG lossless.
import { readFileSync, writeFileSync } from 'node:fs';
const j = JSON.parse(readFileSync('docs/quality/codecs.json', 'utf8'));
const K = v => (v / 1024).toFixed(0) + ' KB';
const lossy = ['canvas-jpeg', 'mozjpeg', 'canvas-webp', 'webp', 'avif'];
let md = '# Image codecs at equal quality (group 10 part 3.1)\n\nEach encoder searched for the smallest file with SSIM ≥ 0.98 against the original (our SSIM, lib/ssim.ts, images above 4 MP compared at ≤ 4 MP). Chromium 147 on 4 cores, unthrottled. AVIF above 4 MP is one encode at quality 50 (marked *), because each search step takes 10–40 s single-threaded.\n\n';
md += '| image | MP | original | ' + lossy.join(' | ') + ' |\n|---|---|---|' + lossy.map(() => '---').join('|') + '|\n';
const tot = Object.fromEntries(lossy.map(k => [k, { b: 0, ms: 0, n: 0 }]));
const ratios = { mozjpeg: [], avif: [] };
for (const [name, r] of Object.entries(j)) {
  const mp = (r.w * r.h / 1e6).toFixed(1);
  md += `| ${name.replace('img/', '')} | ${mp} | ${K(r.bytes)} | ` + lossy.map(k => {
    const e = r[k]; if (!e) return '–';
    const star = e.tries === 1 && k === 'avif' ? '*' : '';
    if (e.reached !== false) { tot[k].b += e.bytes; tot[k].ms += e.ms; tot[k].n++; }
    return `${K(e.bytes)}${star} q${e.q} ${e.ms} ms${e.reached === false ? ' (short)' : ''}`;
  }).join(' | ') + ' |\n';
  if (r.mozjpeg && r['canvas-jpeg']) ratios.mozjpeg.push(r.mozjpeg.bytes / r['canvas-jpeg'].bytes);
  if (r.avif && r['canvas-jpeg']) ratios.avif.push(r.avif.bytes / r['canvas-jpeg'].bytes);
}
const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
md += `\nMozJPEG vs canvas JPEG at the same SSIM: median ${(100 * (med(ratios.mozjpeg) - 1)).toFixed(0)}% size, smaller on ${ratios.mozjpeg.filter(x => x < 1).length} of ${ratios.mozjpeg.length} images. AVIF vs canvas JPEG: median ${(100 * (med(ratios.avif) - 1)).toFixed(0)}%.\n`;
md += '\n## PNG, lossless\n\n| image | canvas PNG | OxiPNG level 2 | saved | pixels identical | time |\n|---|---|---|---|---|---|\n';
for (const [name, r] of Object.entries(j)) {
  const c = r['canvas-png'], o = r.oxipng; if (!c || !o) continue;
  md += `| ${name.replace('img/', '')} | ${K(c.bytes)} | ${K(o.bytes)} | ${Math.round(100 * (1 - o.bytes / c.bytes))}% | ${o.identical ? 'yes' : 'NO'} | ${o.ms} ms |\n`;
}
writeFileSync('docs/quality/codecs.md', md);
console.log(md);
