// Builds every emitted React and Vue project with Vite (shared node_modules here).
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import vue from '@vitejs/plugin-vue';
import { readdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const OUT = '/tmp/proto';
const res = [];
for (const id of readdirSync(OUT).filter(d => existsSync(join(OUT, d, 'react')))) {
  for (const fw of ['react', 'vue']) {
    const root = join(OUT, id, fw), t = Date.now();
    try {
      await build({ root, logLevel: 'silent', base: './', plugins: [fw === 'react' ? react() : vue()],
        resolve: { alias: fw === 'react' ? {} : { vue: 'vue/dist/vue.runtime.esm-bundler.js' } },
        build: { outDir: join(root, 'dist'), emptyOutDir: true, assetsInlineLimit: 100000000 } });
      const js = readdirSync(join(root, 'dist/assets')).filter(f => f.endsWith('.js')).reduce((a, f) => a + readFileSync(join(root, 'dist/assets', f)).length, 0);
      res.push({ id, fw, ok: true, ms: Date.now() - t, jsKB: Math.round(js / 1024) });
    } catch (e) { res.push({ id, fw, ok: false, err: String(e.message).slice(0, 300) }); }
  }
}
writeFileSync(join(OUT, 'builds.json'), JSON.stringify(res, null, 1));
const bad = res.filter(r => !r.ok);
console.log('builds', res.length, 'failed', bad.length, bad.slice(0, 3));
for (const fw of ['react', 'vue']) { const r = res.filter(x => x.fw === fw && x.ok); console.log(fw, 'avg ms', Math.round(r.reduce((a, x) => a + x.ms, 0) / r.length), 'js KB', Math.min(...r.map(x => x.jsKB)), '-', Math.max(...r.map(x => x.jsKB))); }
