import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { strFromU8 } from 'fflate';
import { buildStaticModel } from '@/engines/static-embed';
import { vader } from '@/engines/vader';
import { parseTable, SURVEY_SAMPLE } from '@/lib/table';
import {
  analyse, applyFixes, combine, counts, forRag, HEAD, HEAD_CUT, meaningThemes, ruleLabel, survtext, themeTable, themeWords, toCsv, vaderLabel, words, wordThemes,
} from '@/tools/survtext/tool';
import { NEGATIVE, POSITIVE } from '@/tools/survtext/anchors';
import { negCue } from '@/tools/survtext/cues';
import { fakeCtx, inFile, nodeCtx } from '../../helpers-tools';

const DIR = 'public/models/v1/blink-8M';
const w = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
/** nodeCtx with blink-8M built from the self-hosted files (Node cannot fetch /models). */
const embedCtx = (seen: unknown[] = []) => fakeCtx({ 'static-embed:embed': i => ({ vectors: model.embed(i.texts as string[]), dim: model.dim }) }, seen);
const sample = () => parseTable(SURVEY_SAMPLE);
const OPTS = { col: 3, seg: 1, meaning: false, fixes: {} };

describe('vader engine', () => {
  it('scores with the reasons and looks up valences', async () => {
    const r = await vader.run({ op: 'score', texts: ['The agent was rude and unhelpful', 'App works fine'] }, {});
    expect(r.scores!.map(s => s.compound)).toEqual([-0.4588, 0.2023]);
    expect(r.scores![0]!.why).toEqual([['rude', -2]]);
    expect((await vader.run({ op: 'valence', words: ['love', 'app', 'constructor', '__proto__'] }, {})).vals).toEqual([3.2, 0, 0, 0]);
    await expect(vader.run({ op: 'nope' } as never, {})).rejects.toThrow('Unknown operation');
  });
});

describe('labels', () => {
  it('uses ±0.3 for VADER alone and the cross-validated cut-off with the meaning check', () => {
    expect([0.3, 0.29, -0.3, -0.29].map(c => vaderLabel(c))).toEqual(['Positive', 'Unsure', 'Negative', 'Unsure']);
    // The combined mode's cut-off is chosen by cross-validation from the trainer's grid (0.05 to 0.6).
    expect([0.05, 0.15, 0.3, 0.45, 0.6]).toContain(HEAD_CUT);
  });
  it('a complaint phrase makes VADER\'s side Negative whatever the words score', () => {
    expect(ruleLabel(0.6, 'never replied')).toBe('Negative');
    expect(ruleLabel(0.6, null)).toBe('Positive');
    expect(ruleLabel(0.1, null)).toBe('Unsure');
  });
  it('is Unsure only when the head and VADER pick opposite sides or both are weak (round 13)', () => {
    const strong = HEAD_CUT + 0.1, weak = HEAD_CUT / 2;
    expect(combine(0.6, null, null)).toBe('Positive'); // meaning check off: cues, then VADER
    expect(combine(0.6, 'never replied', null)).toBe('Negative');
    expect(combine(strong, null, 'Positive')).toBe('Positive');           // agree
    expect(combine(-strong, null, 'Negative')).toBe('Negative');
    expect(combine(strong, null, 'Negative')).toBe('Unsure');             // opposite sides
    expect(combine(weak, 'did not fix', 'Positive')).toBe('Unsure');      // a cue is a side
    expect(combine(weak, 'did not fix', 'Negative')).toBe('Negative');
    expect(combine(strong, null, 'Unsure')).toBe('Positive');             // head weak: VADER's side
    expect(combine(weak, null, 'Positive')).toBe('Positive');             // VADER weak: the head's side
    expect(combine(-weak, null, 'Negative')).toBe('Negative');
    expect(combine(weak, null, 'Unsure')).toBe('Unsure');                 // both weak
  });
  it('ships a review head for blink-8M with three classes', () => {
    expect(HEAD.classes).toEqual(['Positive', 'Negative', 'Unsure']);
    expect(HEAD.dim).toBe(model.dim);
    expect(HEAD.w.length).toBe(3 * model.dim);
  });
  it('has 20–50 hand-written anchors on each side, none repeated', () => {
    for (const A of [POSITIVE, NEGATIVE]) { expect(A.length).toBeGreaterThanOrEqual(20); expect(A.length).toBeLessThanOrEqual(50); }
    expect(new Set([...POSITIVE, ...NEGATIVE]).size).toBe(POSITIVE.length + NEGATIVE.length);
  });
});

describe('complaint phrases', () => {
  it.each([
    ['Support never replied to my ticket.', 'never replied'],
    ['The mechanic did not fix the problem.', 'did not fix'],
    ["They didn’t even call me back.", "didn't even call me back"],
    ['Customer service was not helpful.', 'not helpful'],
    ['Still waiting for my order.', 'still waiting'],
    ['No refund, no apology.', 'no refund'],
    ['We were overcharged.', 'overcharged'],
    ['They cancelled on me at the last minute.', 'cancelled on me'],
    ['Nobody answers the phone.', 'nobody answers'],
    ['It stopped working after a week.', 'stopped working after'],
    ["I wouldn't recommend them.", "wouldn't recommend"],
  ])('finds the complaint in "%s"', (t, cue) => expect(negCue(t)).toBe(cue));
  it.each([
    'Not bad at all.', 'Never disappoints.', 'Support fixed it the same day.', 'Nothing to complain about.',
    'I would recommend them to anyone.', 'They did not charge me for the extra night.', 'The refund came quickly.',
  ])('finds none in "%s"', t => expect(negCue(t)).toBeNull());
});

describe('themes', () => {
  it('takes shared content words, without stop words or numbers', () => {
    expect(words('The App crashes, the app CRASHES 42 times!')).toEqual(['app', 'crashes', 'times']);
    const t = [['app', 'slow'], ['app'], ['delivery', 'slow'], ['delivery'], ['box']];
    expect(themeWords(t)).toEqual(['app', 'delivery', 'slow']);
    expect(wordThemes(t)).toEqual(['app', 'app', 'delivery', 'delivery', 'Other']);
  });
  it('by meaning, a comment joins the nearest theme it mentions, or a close theme', () => {
    const v = (...x: number[]) => { const a = Float32Array.from(x); const q = Math.hypot(...a); return a.map(y => y / q); };
    const V = [v(1, 0, 0), v(1, 0.1, 0), v(0, 1, 0), v(0, 1, 0.1), v(0.2, 1, 0), v(0.95, 0, 0.3), v(0, 0, 1)];
    const T = [['app'], ['app'], ['delivery'], ['delivery'], ['app', 'delivery'], [], []];
    expect(meaningThemes(V, T)).toEqual(['app', 'app', 'delivery', 'delivery', 'delivery', 'app', 'Other']);
    expect(meaningThemes(V, T.map(() => []))).toEqual(V.map(() => 'Other'));
  });
});

describe('analyse', () => {
  it('reads the sample with VADER alone, as the demo does', async () => {
    const a = await analyse(nodeCtx, sample(), OPTS);
    expect(a.meaning).toBe(false);
    expect(counts(a.comments)).toEqual({ n: 25, p: 11, ng: 8, u: 6 }); // was 12/6/7 before the complaint phrases: "Support never answers" and "nobody called" are now Negative
    const t = themeTable(a.comments);
    expect(t[0]).toEqual({ t: 'app', n: 5, p: 2, ng: 1, u: 2 });
    expect(t.at(-1)!.t).toBe('Other');
    expect(a.comments.find(x => x.t.startsWith('Support never'))!.label).toBe('Negative'); // VADER alone said Positive; the complaint phrase fixes it
    expect(a.comments.find(x => x.t.startsWith('Support never'))!.cue).toBe('never answers');
  });
  it('with the meaning check, is Unsure only on opposite sides or when both are weak', async () => {
    const a = await analyse(embedCtx(), sample(), { ...OPTS, meaning: true });
    expect(a.meaning).toBe(true);
    expect(counts(a.comments)).toEqual({ n: 25, p: 7, ng: 6, u: 12 }); // 9/10/6 with the agree-only rule, 8/5/12 with the anchor vote
    const by = (s: string) => a.comments.find(x => x.t.startsWith(s))!;
    expect(by('Support never').label).not.toBe('Positive');           // VADER alone called this positive
    expect(by('Helpful support but').label).toBe('Unsure');
    expect(by('Items were damaged').label).toBe('Negative');
    expect(by('Quick delivery').label).toBe('Positive');
    expect(by('Items were damaged').m).toBeLessThan(-0.1);
    expect(by('Items were damaged').h).toBe('Negative');
  });
  it('skips blank comments, keeps row numbers and splits by segment', async () => {
    const t = parseTable('who,comment\nA,Love it\nB,\nC,Hate it\n');
    const a = await analyse(nodeCtx, t, { col: 1, seg: 0, meaning: false });
    expect(a.comments.map(x => [x.i, x.seg, x.label])).toEqual([[0, 'A', 'Positive'], [2, 'C', 'Negative']]);
    await expect(analyse(nodeCtx, t, { col: 0, seg: 5, meaning: false })).rejects.toThrow('Pick a column');
    await expect(analyse(nodeCtx, parseTable('a,b\n1,\n'), { col: 1, seg: -1, meaning: false })).rejects.toThrow('no comments');
  });
  it('lets the user fix labels; the fix shows in the export', async () => {
    const a = await analyse(nodeCtx, sample(), OPTS);
    const i = a.comments.find(x => x.t.startsWith('Helpful support but'))!.i;
    const cs = applyFixes(a.comments, { [String(i)]: 'Negative' });
    const x = cs.find(y => y.i === i)!;
    expect([x.label, x.auto, x.fixed]).toEqual(['Negative', 'Positive', true]);
    expect(applyFixes(cs, {}).find(y => y.i === i)!.fixed).toBe(false);
    const csv = toCsv(cs);
    expect(csv.startsWith('﻿row,segment,theme,sentiment,changed by hand,vader score,complaint phrase,meaning score,comment\n')).toBe(true);
    expect(csv).toContain(`${i + 2},Abu Dhabi,support,Negative,yes,0.4118,,,Helpful support but the wait was too long\n`);
    expect(csv).toContain(',Dubai,support,Negative,,0.4019,never answers,,Support never answers the phone\n');
  });
  it('guards spreadsheet formulas in the export and the handoff', async () => {
    const t = parseTable('comment\n"=HYPERLINK(""http://x"",""great"")"\n+1 love it\n');
    const cs = applyFixes((await analyse(nodeCtx, t, { col: 0, seg: -1, meaning: false })).comments, {});
    for (const s of [toCsv(cs), forRag(cs)]) {
      expect(s).toContain(`"'=HYPERLINK(""http://x"",""great"")"`);
      expect(s).toContain("'+1 love it");
      expect(s).not.toMatch(/(^|\n|,)[=+@]/);
    }
  });
});

describe('pipeline', () => {
  it('exports comments-analysed.csv with the fixes', async () => {
    const f = inFile('survey.csv', new TextEncoder().encode(SURVEY_SAMPLE), 'text/csv');
    const r = await survtext.pipeline(nodeCtx, [f], { ...OPTS, fixes: { '0': 'Negative' } });
    expect(r.files[0]!.name).toBe('comments-analysed.csv');
    expect(r.message).toBe('25 comments: 10 positive, 9 negative, 6 unsure.'); // was 11/7/7 before the complaint phrases
    expect(strFromU8(r.files[0]!.bytes)).toContain('2,Abu Dhabi,support,Negative,yes,');
    expect(() => survtext.optionsSchema.parse({ ...OPTS, fixes: { x: 'Negative' } })).toThrow();
    expect(() => survtext.optionsSchema.parse({ ...OPTS, fixes: { '1': 'Great' } })).toThrow();
  });
  it('reads a text file as one comment per line', async () => {
    const f = inFile('c.txt', new TextEncoder().encode('Great service\n\nAwful wait\n'), 'text/plain');
    const r = await survtext.pipeline(nodeCtx, [f], { col: 0, seg: -1, meaning: false, fixes: {} });
    expect(r.stats).toMatchObject({ comments: 2, positive: 1, negative: 1, meaning: 0 });
  });
});

describe('comments not in English', () => {
  it('counts comments with letters but no Latin ones, and says they show as Unsure', async () => {
    const { notLatin, notLatinNote } = await import('@/tools/survtext/tool');
    const cs = ['The app keeps logging me out.', 'التطبيق ممتاز', 'डिलीवरी बहुत धीमी है', '5/5', 'Great, شكرا'].map(t => ({ t }));
    expect(notLatin(cs)).toBe(2); // '5/5' has no letters; the mixed one has Latin letters
    expect(notLatinNote(2, 5)).toBe('2 of 5 comments are not in English. Sentiment here reads English only, so they show as Unsure.');
    expect(notLatinNote(40, 40)).toBe('All 40 comments are not in English. Sentiment here reads English only, so they show as Unsure.');
    expect(notLatinNote(1, 1)).toBe('This comment is not in English. Sentiment here reads English only, so it shows as Unsure.');
  });
});
