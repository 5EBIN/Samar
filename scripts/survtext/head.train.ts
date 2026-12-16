// Trains the feedback analyser's review head (Sebin, item 3, 2026-12-15) and writes tools/survtext/head.json.
//   npx vitest run -c scripts/survtext/vitest.config.ts
// Training data: the 250 hand-labelled reviews (tests/correctness/fixtures/reviews.ts, 100; reviews-more.ts, 150, added
// for round 13) plus the hand-written anchor sentences (tools/survtext/anchors.ts). The confirmation sets
// (reviews-test.ts, reviews-test-v2.ts) are never read here.
// Lambda, the head's sure threshold and the VADER cut-off for the combined mode are chosen by 5-fold cross-validation
// over the 250 (anchors always in training): the most comments given a side while out-of-fold precision is ≥ TARGET.
// Rule (Sebin, round 13): Unsure only when VADER and the head pick opposite sides, or both are weak.
import fs from 'node:fs';
import { it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { predict, train, type HeadJson } from '@/engines/static-embed/head';
import { vader } from '@/engines/vader';
import { NEGATIVE, POSITIVE } from '@/tools/survtext/anchors';
import { negCue } from '@/tools/survtext/cues';
import { REVIEWS as R100 } from '@/tests/correctness/fixtures/reviews';
import { REVIEWS_MORE } from '@/tests/correctness/fixtures/reviews-more';
import { pick } from '@/tools/survtext/combine';

const REVIEWS = [...R100, ...REVIEWS_MORE];

const DIR = 'public/models/v1/blink-8M';
const wb = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(wb.buffer.slice(wb.byteOffset, wb.byteOffset + wb.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
const CLASSES = ['Positive', 'Negative', 'Unsure'] as const;
const Y = { P: 0, N: 1, M: 2 } as const;
const LAMBDAS = [1e-4, 1e-3, 3e-3, 1e-2];
const SURES = [0.34, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9];
const CUTS = [0.05, 0.15, 0.3, 0.45, 0.6];
// Sebin's bar (round 13). It was 0.97 for the 100-review head; with the new rule no setting reaches 0.97 at a usable
// Unsure share on the 250 (cross-validated sweep in DECISIONS.md, 2026-12-16).
const TARGET = 0.95;

const side = (c: number, cue: string | null, cut: number) => (cue ? 1 : c >= cut ? 0 : c <= -cut ? 1 : 2);

it('trains the review head', async () => {
  const texts = REVIEWS.map(r => r[0]);
  const { scores } = await vader.run({ op: 'score', texts }, {});
  const cues = texts.map(negCue);
  const vs = model.embed(texts), dim = vs[0]!.length;
  const av = model.embed([...POSITIVE, ...NEGATIVE]);
  const anchors = av.map((v, i) => ({ v, y: i < POSITIVE.length ? 0 : 1 }));
  const ex = REVIEWS.map((r, i) => ({ v: vs[i]!, y: Y[r[1]] }));
  let best: { lambda: number; sure: number; cut: number; prec: number; picked: number; unsure: number } | null = null;
  for (const lambda of LAMBDAS) {
    const oof: { label: number; p: number }[] = new Array(ex.length);
    for (let f = 0; f < 5; f++) {
      const tr = [...anchors, ...ex.filter((_, i) => i % 5 !== f)];
      const { w, b } = train(tr, 3, dim, { lambda });
      const h = { name: 'cv', classes: [...CLASSES], dim, w: Float32Array.from(w), b: Float32Array.from(b), sure: 0 };
      ex.forEach((x, i) => { if (i % 5 === f) { const p = predict(h, x.v); oof[i] = { label: CLASSES.indexOf(p.label as never), p: p.p }; } });
    }
    for (const sure of SURES) for (const cut of CUTS) {
      let picked = 0, right = 0, unsure = 0;
      ex.forEach((x, i) => {
        const hd = oof[i]!.p >= sure ? oof[i]!.label : 2, vd = side(scores![i]!.compound, cues[i]!, cut);
        const l = pick(vd, hd);
        if (l === 2) { unsure++; return; }
        picked++; if (l === x.y) right++;
      });
      const prec = right / picked;
      if (process.env.DIAG === `${lambda} ${sure} ${cut}`) ex.forEach((x, i) => {
        const hd = oof[i]!.p >= sure ? oof[i]!.label : 2, vd = side(scores![i]!.compound, cues[i]!, cut), l = pick(vd, hd);
        if (l !== 2 && l !== x.y) console.log(`WRONG y${x.y} v${vd} h${hd}(${oof[i]!.p.toFixed(2)}) c${scores![i]!.compound.toFixed(2)} ${texts[i]}`);
      });
      if (prec >= TARGET && (!best || picked > best.picked)) best = { lambda, sure, cut, prec, picked, unsure };
      console.log(`lambda ${lambda} sure ${sure} cut ${cut}: ${right}/${picked} (${(prec * 100).toFixed(1)}%), unsure ${unsure}`);
    }
  }
  if (!best) throw new Error('No setting reaches the target');
  console.log('CHOSEN', best);
  const { w, b } = train([...anchors, ...ex], 3, dim, { lambda: best.lambda });
  const head: HeadJson = { name: 'review sentiment', model: 'blink-8M', classes: [...CLASSES], dim, w: w.map(x => Math.round(x * 1e5) / 1e5), b: b.map(x => Math.round(x * 1e5) / 1e5), sure: best.sure };
  fs.writeFileSync('tools/survtext/head.json', JSON.stringify({ written: 'scripts/survtext/head.train.ts', cut: best.cut, cv: { lambda: best.lambda, precision: best.prec, picked: best.picked, unsure: best.unsure, of: ex.length }, head }) + '\n');
});
