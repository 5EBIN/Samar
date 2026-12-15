import fs from 'node:fs';
import '../../helpers-pdfjs';
import { describe, expect, it } from 'vitest';
import { buildStaticModel } from '@/engines/static-embed';
import { analyse, ats, evidenceLines, fromCosine, has, meaningSims, missingInput, overlap, parseWarnings, requirements, resumeText, SAMPLE_JOB, SAMPLE_RESUME, SKILLS } from '@/tools/ats/tool';
import { fakeCtx, inFile, nodeCtx, samplePdf } from '../../helpers-tools';

const DIR = 'public/models/v1/blink-8M';
const w = fs.readFileSync(`${DIR}/model.safetensors`);
const model = buildStaticModel(w.buffer.slice(w.byteOffset, w.byteOffset + w.length) as ArrayBuffer, JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')));
const embedCtx = (seen: unknown[] = []) => fakeCtx({ 'static-embed:embed': i => ({ vectors: model.embed(i.texts as string[]), dim: model.dim }) }, seen);

describe('ATS scoring (the demo\'s method)', () => {
  it('scores the demo sample the way the demo did, with every part shown', () => {
    const r = analyse(SAMPLE_RESUME, SAMPLE_JOB);
    // The demo's own code gives 77 (checked 2026-12-11), with the Next.js and AWS requirements Strong while next.js and
    // aws are listed as missing keywords. Sebin's 2026-12-13 ruling applies the real-world fix: a requirement naming a
    // skill the resume never shows is at most Partial, so coverage drops 21 -> 17 and the score 77 -> 73.
    // Group 11 part 5: "js" is no longer found inside "Next.js", so the job no longer asks for JavaScript and the Next.js
    // requirement no longer matches the skills line through it. That requirement is now Missing (the resume has no
    // Next.js and no server-side rendering), coverage 17 -> 15 and the score 73 -> 70.
    expect(r.score).toBe(70);
    expect(r.parts.map(p => [p.name, p.points, p.weight])).toEqual([
      ['Keywords', 25, 35], ['Requirement coverage', 15, 25], ['Sections', 15, 15], ['Bullet quality', 9, 15], ['Job title', 7, 10],
    ]);
    expect({ score: r.score, verdict: r.verdict, parts: r.parts.map(p => p.why) }).toMatchSnapshot();
    expect(r.keywords.miss).toEqual(expect.arrayContaining(['next.js', 'aws']));
    expect(r.keywords.hit).toEqual(expect.arrayContaining(['react', 'typescript', 'docker', 'sql']));
    expect(r.coverage.map(c => c.match)).toMatchSnapshot();
    expect(r.coverage.at(-1)).toMatchObject({ requirement: 'Communicate clearly with designers and product stakeholders', match: 'Missing' });
    expect(r.coverage.filter(c => /Next\.js|AWS/.test(c.requirement)).map(c => [c.match, c.score])).toEqual([['Missing', 0], ['Partial', 0.54]]);
    expect(r.keywords.hit).not.toContain('javascript'); // the job never asks for it
    expect(r.keywords.miss).not.toContain('javascript');
    expect(r.bullets.map(b => [b.strongVerb, b.hasNumber])).toEqual([[true, true], [true, true], [false, false], [true, false]]);
    expect(r.meaning).toBe(false);
  });

  it('gives the same input the same score', () => {
    const a = analyse(SAMPLE_RESUME, SAMPLE_JOB), b = analyse(SAMPLE_RESUME, SAMPLE_JOB);
    expect(b).toEqual(a);
  });

  it('matches skills by synonym on word boundaries only', () => {
    expect(has('Shipped with K8S', SKILLS.kubernetes!)).toBe(true);
    expect(has('Postgres and MySQL', SKILLS.sql!)).toBe(true);
    expect(has('Experience with Next.js and Node.js', SKILLS.javascript!)).toBe(false); // group 11 part 5
    expect(has('JS and TS', SKILLS.javascript!)).toBe(true);
    expect(has('ES6/JS', SKILLS.javascript!)).toBe(true);
    expect(has('reactive programming', SKILLS.react!)).toBe(false);
    expect(has('set up CI/CD', SKILLS['ci/cd']!)).toBe(true);
    expect(has('javascript', SKILLS.java!)).toBe(false);
  });

  it('finds requirement lines and evidence lines', () => {
    expect(requirements(SAMPLE_JOB)).toHaveLength(6);
    expect(requirements('Requirements:\n- Nice office\n- Strong Python knowledge for data work')).toEqual(['Strong Python knowledge for data work']);
    // A number that starts the requirement stays; only the list marker (-, •, *, 1. or 1)) goes.
    expect(requirements('- 5+ years of experience with TypeScript\n2. 3 years running Postgres in production\n3) Strong SQL knowledge')).toEqual([
      '5+ years of experience with TypeScript', '3 years running Postgres in production', 'Strong SQL knowledge']);
    expect(evidenceLines(SAMPLE_RESUME).at(-1)).toMatch(/^JavaScript, TypeScript/);
    expect(overlap('Deploy services on AWS with Docker', 'Docker and AWS deployments')).toBeGreaterThan(0.55);
  });

  it('skips the intro sentence when the posting lists its requirements (real-world fix)', () => {
    const job = 'We are hiring an engineer with strong experience in our product team who will build great things.\n\nRequirements:\n- Build React apps with TypeScript\n- Write tests for every feature';
    expect(requirements(job)).toEqual(['Build React apps with TypeScript', 'Write tests for every feature']);
    expect(requirements('We need someone with strong experience building React apps for clients.')).toHaveLength(1);
  });

  it('leaves nice-to-have and bonus lines out of the requirements (real-world fix)', () => {
    const job = 'Requirements:\n- Build React apps with TypeScript\n- Nice to have: experience with Rust\n- Bonus: knowledge of Go\n- Preferred: years of Elixir\n- A plus: ability to design logos';
    expect(requirements(job)).toEqual(['Build React apps with TypeScript']);
  });

  it('knows GraphQL and the verb forms of communication (real-world fix)', () => {
    expect(has('Built a GraphQL gateway', SKILLS.graphql!)).toBe(true);
    expect(has('graphqlish', SKILLS.graphql!)).toBe(false);
    expect(has('Communicated release plans to sales', SKILLS.communication!)).toBe(true);
    const r = analyse('- Built a GraphQL API\n- Communicated weekly with clients', 'Requirements:\n- Strong GraphQL experience\n- Communicate with clients');
    expect(r.keywords.hit).toEqual(expect.arrayContaining(['graphql', 'communication']));
  });

  it('handles empty input and refuses very long text', () => {
    const r = analyse('', '');
    expect(r.coverage).toEqual([]);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(() => analyse('x'.repeat(60_001), SAMPLE_JOB)).toThrow(/under 60,000 characters/);
  });

  it('names what is missing before a score means anything (app bug 11: an empty pair scored 70)', () => {
    expect(missingInput('', SAMPLE_JOB)).toBe('Add a resume to see a score.');
    expect(missingInput(SAMPLE_RESUME, '  \n')).toBe('Paste a job description to see a score.');
    expect(missingInput('', '')).toBe('Add a resume to see a score.');
    expect(missingInput(SAMPLE_RESUME, SAMPLE_JOB)).toBeNull();
  });

  it('flags long bullets and bullets with no metric', () => {
    const r = analyse('- ' + 'did many things '.repeat(10), SAMPLE_JOB);
    expect(r.bullets[0]).toMatchObject({ strongVerb: false, hasNumber: false, words: 30 });
  });
});

describe('ATS meaning match (blink-8M)', () => {
  it('maps cosines onto the overlap scale', () => {
    expect(fromCosine(0.1)).toBe(0);
    expect(fromCosine(0.2)).toBe(0);
    expect(fromCosine(0.35)).toBeCloseTo(0.5);
    expect(fromCosine(0.9)).toBe(1);
  });

  it('finds a paraphrase the word overlap misses, and keeps the sample score', async () => {
    const job = 'Product Engineer\n\nRequirements:\n- Communicate clearly with designers and product stakeholders';
    // The resume shows the skill (a summary line), so the cap for a missing skill does not apply; the next test covers it.
    const resume = 'Sam Lee · sam@example.com · 0501234567\n\nSUMMARY\nKnown for clear communication in small teams.\n\nEXPERIENCE\n- Worked closely with UX researchers and the product manager on every release';
    const words = analyse(resume, job);
    const seen: unknown[] = [];
    const sims = await meaningSims(embedCtx(seen), resume, job);
    const meant = analyse(resume, job, sims);
    expect(seen).toHaveLength(1);
    expect(meant.meaning).toBe(true);
    expect(words.coverage[0]).toMatchObject({ match: 'Partial', by: 'words' });
    expect(meant.coverage[0]!.score).toBeGreaterThan(words.coverage[0]!.score);
    expect(meant.coverage[0]).toMatchObject({ match: 'Strong', by: 'meaning' });

    // On the sample, meaning changes one line only: the Next.js requirement goes from Missing to Partial (capped, because
    // the resume never shows Next.js). Before group 11 part 5 it was already Partial by words, so nothing changed.
    const s = analyse(SAMPLE_RESUME, SAMPLE_JOB), sm = analyse(SAMPLE_RESUME, SAMPLE_JOB, await meaningSims(embedCtx(), SAMPLE_RESUME, SAMPLE_JOB));
    expect(sm.coverage.map(c => c.match)).toEqual(s.coverage.map(c => (/Next\.js/.test(c.requirement) ? 'Partial' : c.match)));
    expect(sm.coverage.find(c => /Next\.js/.test(c.requirement))!.score).toBeLessThanOrEqual(0.54);
    expect(sm.score).toBe(s.score + 2);
  });

  it('caps a requirement at Partial when the resume never shows the skill it names (real-world fix)', async () => {
    const job = 'Product Engineer\n\nRequirements:\n- Communicate clearly with designers and product stakeholders';
    const resume = 'Sam Lee · sam@example.com · 0501234567\n\nEXPERIENCE\n- Worked closely with UX researchers and the product manager on every release';
    const r = analyse(resume, job, await meaningSims(embedCtx(), resume, job));
    expect(r.keywords.miss).toContain('communication');
    expect(r.coverage[0]).toMatchObject({ match: 'Partial', by: 'meaning', score: 0.54 });
  });

  it('does not match an unrelated line by meaning', async () => {
    const job = 'Requirements:\n- Deploy and run services on AWS with Docker';
    const resume = '- I enjoy baking sourdough bread on weekends';
    const r = analyse(resume, job, await meaningSims(embedCtx(), resume, job));
    expect(r.coverage[0]!.match).toBe('Missing');
  });

  it('skips the model when there is nothing to match', async () => {
    const seen: unknown[] = [];
    expect(await meaningSims(embedCtx(seen), 'no bullets here', SAMPLE_JOB)).toEqual(Array(6).fill([]));
    expect(seen).toHaveLength(0);
  });
});

describe('ATS pipeline and parse test', () => {
  it('reads a PDF resume with pdf.js and scores it', async () => {
    const pdf = await samplePdf('Resume', 1);
    expect(await resumeText(nodeCtx, await samplePdf('Resume', 1))).toMatch(/^Resume · page 1[\s\S]*Sample line 18/);
    const r = await ats.pipeline(nodeCtx, [pdf], { job: SAMPLE_JOB });
    expect(r.message).toMatch(/^Score \d+\/100: /);
    expect(r.stats!.score).toBeGreaterThanOrEqual(0);
  });
  it('reads a .txt resume, and refuses Word files and an empty resume', async () => {
    const r = await ats.pipeline(nodeCtx, [inFile('cv.txt', new TextEncoder().encode(SAMPLE_RESUME), 'text/plain')], { job: SAMPLE_JOB });
    expect(r.stats!.score).toBe(analyse(SAMPLE_RESUME, SAMPLE_JOB).score);
    await expect(ats.pipeline(nodeCtx, [inFile('cv.docx', new Uint8Array(4))], { job: SAMPLE_JOB })).rejects.toThrow(/Word files are not supported yet/);
    await expect(ats.pipeline(nodeCtx, [], { job: SAMPLE_JOB, resume: '  ' })).rejects.toThrow('Add a resume.');
    await expect(ats.pipeline(nodeCtx, [], { job: ' ', resume: SAMPLE_RESUME })).rejects.toThrow('Add a job description.');
    await expect(ats.pipeline(nodeCtx, [], { job: SAMPLE_JOB, bogus: 1 } as never)).rejects.toThrow();
  });
  it('uses the meaning model only when asked', async () => {
    const seen: unknown[] = [];
    await ats.pipeline(embedCtx(seen), [], { job: SAMPLE_JOB, resume: SAMPLE_RESUME });
    expect(seen).toHaveLength(0);
    await ats.pipeline(embedCtx(seen), [], { job: SAMPLE_JOB, resume: SAMPLE_RESUME, meaning: true });
    expect(seen).toHaveLength(1);
  });
  it('warns about what an ATS cannot read', () => {
    expect(parseWarnings(SAMPLE_RESUME)).toEqual([]);
    expect(parseWarnings('Name\tRole | Years')).toEqual([
      'Very little text found. If this is a scanned or image PDF, an ATS cannot read it.',
      'Tables or tab layouts found; columns may be read out of order.',
      'No email address found in the extracted text.',
    ]);
  });
});
