// Step 1 of training the Website maker heads (Sebin, interim upgrade Part 1): writes the labelled rows with their
// blink-8M vectors to scripts/sitegen/out/rows.json for scripts/sitegen/heads_train.py (step 2).
//   npx vitest run -c scripts/sitegen/vitest.config.ts scripts/sitegen/rows.train.ts && python3 scripts/sitegen/heads_train.py
// Rows: Localkit's own hand-written anchors (route.ts), dev sets (tests/fixtures/sitemaker/*-dev.json) and the lines
// Student A labelled (scripts/sitegen/taught-rows.json). Test sets
// (v1 to v6) are never read here. `real` marks hand-written sentences (the dev sets), the only rows used for
// temperature and thresholds; `caught` marks rows a cue rule already places (thresholds use the rest).
import fs from 'node:fs';
import { it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { cuePage, cueType } from '@/engines/sitegen/place';
import { PAGE_ANCHORS, PAGE_KINDS, PAGE_SETS, TEXT_ANCHORS, TEXT_TYPES } from '@/engines/sitegen/route';

const DIR = 'public/models/v1/blink-8M';
const wb = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(wb.buffer.slice(wb.byteOffset, wb.byteOffset + wb.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
const load = <T,>(f: string) => (JSON.parse(fs.readFileSync(`tests/fixtures/sitemaker/${f}`, 'utf8')) as { items: T[] }).items;

it('writes the training rows', () => {
  type Row = { task: string; text: string; label: string; real: boolean; caught: boolean; set?: string[] };
  const rows: Row[] = [
    ...TEXT_TYPES.flatMap(k => TEXT_ANCHORS[k].map(text => ({ task: 'section', text, label: k, real: false, caught: !!cueType(text) }))),
    ...load<{ text: string; type: string }>('sections-dev.json').map(x => ({ task: 'section', text: x.text, label: x.type, real: true, caught: !!cueType(x.text) })),
    ...PAGE_KINDS.flatMap(k => PAGE_ANCHORS[k].map(text => ({ task: 'page', text, label: k, real: false, caught: !!cuePage(text, PAGE_KINDS) }))),
    ...load<{ text: string; set: 'cafe' | 'clinic'; page: string }>('routing-dev.json').map(x => ({ task: 'page', text: x.text, label: x.page, real: true, caught: !!cuePage(x.text, PAGE_SETS[x.set]), set: PAGE_SETS[x.set] })),
    // Lines labelled offline by Sebin's Student A (12-18), filtered as scripts/sitegen/taught-rows.json says. Training only.
    ...(JSON.parse(fs.readFileSync('scripts/sitegen/taught-rows.json', 'utf8')) as { items: { task: string; text: string; label: string }[] }).items.map(x =>
      ({ task: x.task, text: x.text, label: x.label, real: false, caught: x.task === 'section' ? !!cueType(x.text) : !!cuePage(x.text, PAGE_KINDS) })),
  ];
  const vs = model.embed(rows.map(r => r.text));
  fs.mkdirSync('scripts/sitegen/out', { recursive: true });
  fs.writeFileSync('scripts/sitegen/out/rows.json', JSON.stringify({ classes: { section: TEXT_TYPES, page: PAGE_KINDS }, rows: rows.map((r, i) => ({ ...r, vec: Array.from(vs[i]!, x => Math.round(x * 1e7) / 1e7) })) }));
  console.log('rows', rows.length);
});
