// SUPERSEDED 2026-12-17 by scripts/sitegen/rows.train.ts + heads_train.py (Sebin, interim upgrade Part 1); it would
// write the old format. Kept until Sebin says it can be deleted. Do not run.
// Trains the Website maker's two text heads (Sebin, item 1, 2026-12-15) and writes engines/sitegen/heads.json.
//   npx vitest run -c scripts/sitegen/vitest.config.ts
// Training data: Localkit's own labelled dev examples only, i.e. the anchor sentences in route.ts and the dev sets
// tests/fixtures/sitemaker/{sections,routing}-dev.json. The test sets (v1, v2, v3) are never read here.
// Lambda and the sure threshold are chosen by 5-fold cross-validation on that data; the threshold is the lowest top
// probability at which the out-of-fold precision on dev sentences not caught by a cue rule is at least TARGET.
import fs from 'node:fs';
import { it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { predict, train, type Example, type HeadJson } from '@/engines/static-embed/head';
import { cuePage, cueType } from '@/engines/sitegen/place';
import { PAGE_ANCHORS, PAGE_KINDS, PAGE_SETS, TEXT_ANCHORS, TEXT_TYPES } from '@/engines/sitegen/route';

const DIR = 'public/models/v1/blink-8M';
const wb = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(wb.buffer.slice(wb.byteOffset, wb.byteOffset + wb.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
const load = <T,>(f: string) => (JSON.parse(fs.readFileSync(`tests/fixtures/sitemaker/${f}`, 'utf8')) as { items: T[] }).items;

type Row = { text: string; y: number; dev: boolean; set?: readonly string[] };
const LAMBDAS = [1e-4, 1e-3, 3e-3, 1e-2];
// 98% on cross-validated dev predictions (raised from 97% after the v3 first run fell below 95%).
const TARGET = 0.98;
const GRID = Array.from({ length: 15 }, (_, i) => 0.25 + i * 0.05);

function fit(name: string, classes: readonly string[], rows: Row[], caught: (r: Row) => boolean) {
  const vs = model.embed(rows.map(r => r.text)), dim = vs[0]!.length;
  const ex: (Example & Row)[] = rows.map((r, i) => ({ ...r, v: vs[i]! }));
  const fold = (i: number) => i % 5;
  let best: { lambda: number; acc: number; oof: { p: number; ok: boolean; dev: boolean; caught: boolean }[] } | null = null;
  for (const lambda of LAMBDAS) {
    const oof: { p: number; ok: boolean; dev: boolean; caught: boolean }[] = [];
    for (let f = 0; f < 5; f++) {
      const tr = ex.filter((_, i) => fold(i) !== f), te = ex.filter((_, i) => fold(i) === f);
      const m = train(tr, classes.length, dim, { lambda });
      const head = { name, classes: [...classes], dim, w: Float32Array.from(m.w), b: Float32Array.from(m.b), sure: 0 };
      for (const x of te) {
        const allow = x.set ? classes.filter(c => x.set!.includes(c)) : undefined;
        const r = predict(head, x.v, allow);
        oof.push({ p: r.p, ok: r.label === classes[x.y], dev: x.dev, caught: caught(x) });
      }
    }
    const d = oof.filter(o => o.dev), acc = d.filter(o => o.ok).length / d.length;
    console.log(name, 'lambda', lambda, 'CV accuracy on dev sentences', (acc * 100).toFixed(1));
    if (!best || acc > best.acc) best = { lambda, acc, oof };
  }
  const left = best!.oof.filter(o => o.dev && !o.caught);
  const table = GRID.map(t => { const a = left.filter(o => o.p >= t); return { t: Math.round(t * 100) / 100, prec: a.length ? a.filter(o => o.ok).length / a.length : 1, cover: a.length / left.length }; });
  const sure = table.find(r => r.prec >= TARGET)?.t ?? 0.95;
  console.log(name, 'threshold table (dev, model only):', table.map(r => `${r.t}: ${(r.prec * 100).toFixed(0)}%/${(r.cover * 100).toFixed(0)}%`).join('  '));
  const m = train(ex, classes.length, dim, { lambda: best!.lambda });
  const round = (x: number) => Math.round(x * 1e5) / 1e5;
  const out: HeadJson = { name, model: 'blink-8M', classes: [...classes], dim, w: m.w.map(round), b: m.b.map(round), sure };
  console.log(name, 'chosen lambda', best!.lambda, 'sure', sure, 'examples', rows.length, `(${rows.filter(r => r.dev).length} dev)`);
  return out;
}

it('trains the heads', () => {
  const T = [...TEXT_TYPES];
  const secRows: Row[] = [
    ...T.flatMap((k, y) => TEXT_ANCHORS[k].map(text => ({ text, y, dev: false }))),
    ...load<{ text: string; type: string }>('sections-dev.json').map(x => ({ text: x.text, y: T.indexOf(x.type as never), dev: true })),
  ];
  const P = [...PAGE_KINDS];
  const routeRows: Row[] = [
    ...P.flatMap((k, y) => PAGE_ANCHORS[k].map(text => ({ text, y, dev: false }))),
    ...load<{ text: string; set: 'cafe' | 'clinic'; page: string }>('routing-dev.json').map(x => ({ text: x.text, y: P.indexOf(x.page as never), dev: true, set: PAGE_SETS[x.set] })),
  ];
  const type = fit('section-type', T, secRows, r => !!cueType(r.text));
  const page = fit('page', P, routeRows, r => !!cuePage(r.text, (r.set ?? P) as never));
  fs.writeFileSync('engines/sitegen/heads.json', JSON.stringify({ written: 'scripts/sitegen/heads.train.ts', type, page }) + '\n');
});
