// Answer box eval (Sebin's 12-16 plan, part 4): 40 hand-written questions over the sample files, 10 of them not answered
// by the files. Retrieval is the tool's own hybrid search (k = 4, as the page); the answer box only reads its passages.
// Gates set before the first run: no shown span that is not word for word in the files, and no answer to a question the
// files do not answer. Exact match and overlap are reported.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { answer, GLUE, NOT_FOUND, questionType, selfCheck, sentences } from '@/tools/rag/answer';
import { buildIndex, denseIndex, hybrid, SAMPLE, tokens } from '@/tools/rag/search';
import { chunkAll } from '@/tools/rag/tool';

const DIR = 'public/models/v1/blink-8M';
const w = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
const embed = (t: string[]) => model.embed(t);

type Item = { q: string; type: string; answer: string | null; src: string | null };
const E = JSON.parse(fs.readFileSync('tests/fixtures/rag-answer/eval.json', 'utf8')) as { files: [string, string][]; items: Item[] };
const files: [string, string][] = [...SAMPLE, ...E.files];
const chunks = chunkAll(files);
const ix = buildIndex(chunks);
const dense = denseIndex(embed(chunks.map(c => c.text)));
const norm = (s: string) => s.toLowerCase().replace(/[“”"'.;,!?]+$/g, '').replace(/\s+/g, ' ').trim();
const f1 = (a: string, b: string) => {
  const x = tokens(a), y = tokens(b); if (!x.length || !y.length) return 0;
  const yc = new Map<string, number>(); y.forEach(t => yc.set(t, (yc.get(t) ?? 0) + 1));
  let hit = 0; for (const t of x) { const n = yc.get(t) ?? 0; if (n) { hit++; yc.set(t, n - 1); } }
  return hit ? (2 * hit) / (x.length + y.length) : 0;
};

describe('answer box: building blocks', () => {
  it('question types follow the fixed rules', () => {
    expect(questionType('How long does shipping take?')).toBe('duration');
    expect(questionType('How much is the mouse?')).toBe('price');
    expect(questionType('Is it in stock?')).toBe('yesno');
    expect(questionType('Where is the shop?')).toBe('place');
    expect(questionType('What is your phone number?')).toBe('contact');
    expect(questionType('When do you open?')).toBe('hours');
    expect(questionType('How do I make a claim?')).toBe('other');
  });
  it('sentences are exact slices of their passage', () => {
    for (const s of sentences(chunks)) expect(chunks[s.chunk]!.text.includes(s.text)).toBe(true);
  });
  it('the self-check refuses a label that is not on the list and a span that is not in the source', () => {
    const s = sentences(chunks)[1]!;
    const ok = { found: true as const, type: 'other' as const, label: 'Best match: ', span: s.text.slice(0, 10), quotes: [s], shown: '' };
    ok.shown = ok.label + '“' + ok.span + '”';
    expect(selfCheck(ok, chunks)).toBe(true);
    expect(selfCheck({ ...ok, label: 'Sure! ', shown: 'Sure! “' + ok.span + '”' }, chunks)).toBe(false);
    expect(selfCheck({ ...ok, span: 'free returns forever', shown: ok.label + '“free returns forever”' }, chunks)).toBe(false);
    expect(GLUE.length).toBeLessThan(12);
  });
});

describe('answer box eval (40 questions, 10 unanswerable)', () => {
  it('copies spans only, never answers what the files do not say, and reports exact match and overlap', async () => {
    let em = 0, ov = 0, answered = 0, wrong = 0, falseAns = 0, notInFiles = 0, notFound = 0;
    const misses: string[] = [];
    const all = files.map(([, t]) => t).join('\n') + '\n' + chunks.map(c => c.text).join('\n');
    for (const it of E.items) {
      const qv = embed([it.q])[0]!;
      const hits = hybrid(ix, dense, it.q, qv, 4);
      const a = await answer(it.q, hits, embed);
      if (a.found && !all.includes(a.span)) notInFiles++;
      if (a.found && !a.shown.startsWith(a.label)) notInFiles++;
      if (it.answer === null) {
        if (a.found) { falseAns++; misses.push(`ANSWERED unanswerable: ${it.q} → ${a.shown}`); }
        continue;
      }
      if (!a.found) { notFound++; misses.push(`not found: ${it.q} (want “${it.answer}”)`); continue; }
      answered++;
      const o = f1(a.span, it.answer); ov += o;
      if (norm(a.span) === norm(it.answer)) em++;
      else misses.push(`${o === 0 ? 'WRONG' : 'partial'} ${o.toFixed(2)}: ${it.q} → ${a.shown} (want “${it.answer}”)`);
      if (o === 0) wrong++;
    }
    const n = E.items.filter(i => i.answer !== null).length;
    console.log(`answer box: exact ${em}/${n} (${(100 * em / n).toFixed(1)}%), mean overlap F1 ${(ov / n).toFixed(3)} (over all answerable), answered ${answered}/${n}, not found ${notFound}, wrong span ${wrong}; unanswerable answered ${falseAns}/10; spans not in files ${notInFiles}\n  ${misses.join('\n  ')}`);
    expect(notInFiles).toBe(0);
    expect(falseAns).toBe(0);
    expect(NOT_FOUND).toBe('Not found in your files');
  }, 60000);
});
