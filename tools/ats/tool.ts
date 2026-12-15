// ATS and resume checker (HANDOFF §8). A deterministic score out of 100 with every part shown:
// keywords 35, requirement coverage 25, sections 15, bullet quality 15, job title 10.
// The weighting idea is adapted from the open-source Resume Matcher (Apache-2.0); the code is written here.
// Requirement coverage matches each requirement to its closest resume line by word overlap with skill synonyms and,
// once the meaning model (blink-8M) is on, by embedding similarity too: the better of the two counts.
// Same input and same mode, same score.
import { z } from 'zod';
import { ToolError, type Ctx, type ToolDef } from '../types';

export const MAX_CHARS = 60_000;

/** Skills and their synonyms, as in the demo. */
export const SKILLS: Readonly<Record<string, readonly string[]>> = {
  javascript: ['js', 'javascript', 'es6'], typescript: ['ts', 'typescript'], react: ['react', 'reactjs', 'react.js'],
  'next.js': ['next', 'nextjs', 'next.js'], node: ['node', 'nodejs', 'node.js'], python: ['python', 'py'], java: ['java'],
  'spring boot': ['spring', 'spring boot', 'springboot'], sql: ['sql', 'postgres', 'postgresql', 'mysql'], aws: ['aws', 'amazon web services'],
  docker: ['docker', 'containers'], kubernetes: ['kubernetes', 'k8s'], 'ci/cd': ['ci/cd', 'ci', 'cd', 'github actions', 'jenkins'],
  git: ['git', 'github'], 'rest api': ['rest', 'api', 'apis', 'restful'], testing: ['testing', 'tests', 'jest', 'pytest', 'unit tests'],
  agile: ['agile', 'scrum', 'sprint'], llm: ['llm', 'llms', 'gpt', 'claude', 'langchain', 'langgraph'],
  'machine learning': ['machine learning', 'ml'], communication: ['communication', 'communicate', 'communicated', 'communicating', 'stakeholders', 'presented'], graphql: ['graphql'],
  leadership: ['led', 'leadership', 'mentored', 'managed'],
};
export const STOP = new Set('a about after also an and any are as at be by for from has have in is it its of on or our that the this to we will with you your who what able about across into using use work working strong experience years year plus etc job role team'.split(' '));
export const stem = (w: string) => w.toLowerCase().replace(/[^a-z0-9+#./]/g, '').replace(/(ing|ed|es|s)$/, '');
export const words = (t: string) => t.toLowerCase().match(/[a-z0-9+#./]+/g) ?? [];
export const VERBS = /^(built|led|designed|developed|created|reduced|increased|improved|launched|shipped|automated|migrated|implemented|optimized|optimised|cut|grew|owned|delivered|architected|mentored|scaled|wrote|managed|drove|analysed|analyzed|deployed|presented|released|resolved|trained|negotiated|established|saved)\b/i;
const synRe = new Map<string, RegExp>();
export const has = (t: string, syn: readonly string[]) => syn.some(s => {
  let re = synRe.get(s);
  // No dot before a synonym, so "js" is not found inside "Next.js" or "Node.js" (group 11 part 5: a job that named only
  // Next.js was listed as asking for JavaScript).
  if (!re) synRe.set(s, re = new RegExp('(^|[^a-z.])' + s.replace(/[.+/]/g, '\\$&') + '([^a-z]|$)', 'i'));
  return re.test(t);
});

export const SAMPLE_RESUME = 'Aisha Rahman\nSoftware Engineer · aisha.r@example.com · +971 50 000 0000\n\nSUMMARY\nFull-stack engineer building React and Node.js products.\n\nEXPERIENCE\nSoftware Engineer, Talabat-style delivery startup (2023–2025)\n- Built a React and TypeScript dashboard used by 400 restaurant partners\n- Reduced API response time 38% by adding Redis caching to Node.js services\n- Worked on payments integration with the team\n- Wrote unit tests with Jest and set up GitHub Actions CI\n\nEDUCATION\nB.Tech Computer Science, 2023\n\nSKILLS\nJavaScript, TypeScript, React, Node.js, PostgreSQL, Git, Docker';
export const SAMPLE_JOB = 'Frontend Engineer (React)\n\nRequirements:\n- 2+ years building production apps with React and TypeScript\n- Experience with Next.js and server-side rendering\n- Strong SQL and REST API design\n- Write automated tests and maintain CI/CD pipelines\n- Deploy and run services on AWS with Docker\n- Communicate clearly with designers and product stakeholders';

export type Match = 'Strong' | 'Partial' | 'Missing';
export type Part = { name: string; weight: number; share: number; points: number; why: string };
export type Coverage = { requirement: string; evidence: string | null; score: number; match: Match; by: 'words' | 'meaning' };
export type Bullet = { text: string; strongVerb: boolean; hasNumber: boolean; words: number };
export type Report = {
  score: number; verdict: 'Strong fit' | 'Partial fit' | 'Weak fit'; parts: Part[];
  keywords: { hit: string[]; miss: string[] }; coverage: Coverage[]; bullets: Bullet[]; meaning: boolean;
};

const matchOf = (s: number): Match => (s >= 0.55 ? 'Strong' : s >= 0.25 ? 'Partial' : 'Missing');

const LIST_ITEM = /^\s*(?:[-•*]|\d+[.)])\s+/;
/** Requirement lines of a job description: lines that read like a requirement. When the posting has list items, only
 * list items count, so its intro sentence ("We are hiring…") is not a requirement (real-world pass); nice-to-have and
 * bonus lines never count against the score. */
export function requirements(job: string): string[] {
  const lines = job.split('\n'), listed = lines.some(l => LIST_ITEM.test(l));
  return lines.filter(l => !listed || LIST_ITEM.test(l)).map(s => s.replace(/^\s*(?:[-•*]|\d+[.)])?\s*/, '').trim())
    .filter(s => s.length > 18 && !/^requirements?:?$/i.test(s) && !/^(nice to have|bonus|preferred|a plus)\b/i.test(s)
      && /\b(experience|build|write|strong|deploy|communicat|knowledge|ability|years?|maintain|design|run|own|lead)/i.test(s));
}
export const bulletLines = (resume: string) => resume.split('\n').filter(s => /^\s*[-•*]/.test(s)).map(s => s.replace(/^\s*[-•*]\s*/, '').trim());
/** Lines a requirement may be matched to: bullets, then skills lines and comma lists, as in the demo. */
export const evidenceLines = (resume: string) => bulletLines(resume).concat(resume.split('\n').filter(l => /skills/i.test(l) || /,/.test(l)));

const norm = (t: string) => {
  const ws = new Set(words(t).filter(w => !STOP.has(w)).map(stem));
  for (const [k, s] of Object.entries(SKILLS)) if (has(t, s)) ws.add('§' + k);
  return ws;
};
/** The demo's overlap score: shared stems, with a skill counting double, over a floor of 3 or 60% of the requirement. */
export function overlap(req: string, line: string): number {
  const a = norm(req), b = norm(line);
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += x[0] === '§' ? 2 : 1;
  return inter / Math.max(3, a.size * 0.6);
}

/** Maps a cosine between blink-8M embeddings onto the same 0..1 scale as the overlap score: 0.2 or less counts nothing,
 * 0.5 or more counts fully, so Strong (0.55) starts near a cosine of 0.37 and Partial (0.25) near 0.28. Set from the sample:
 * true matches scored 0.46 to 0.53, a paraphrase with no shared skill 0.38, unrelated lines 0.22 or less. Not yet checked
 * on labelled pairs (SKIPPED-CHECKS.md). */
export const MEANING_SCALE = { zero: 0.2, full: 0.5 } as const;
export const fromCosine = (c: number) => Math.max(0, Math.min(1, (c - MEANING_SCALE.zero) / (MEANING_SCALE.full - MEANING_SCALE.zero)));

/** What is missing before a score means anything. With no resume or no job description every "0 of 0" part scores
 * full marks, so an empty pair read 70/100; the page and the pipeline show no score until both are in. */
export function missingInput(resume: string, job: string): string | null {
  if (!resume.trim()) return 'Add a resume to see a score.';
  if (!job.trim()) return 'Paste a job description to see a score.';
  return null;
}

/** sims[i][j]: cosine between requirement i and evidence line j, when the meaning model is on. */
export function checkLength(resume: string, job: string) {
  if (resume.length > MAX_CHARS || job.length > MAX_CHARS) throw new ToolError(`Keep the resume and the job description under ${MAX_CHARS.toLocaleString('en')} characters each.`);
}

export function analyse(resume: string, job: string, sims?: number[][]): Report {
  checkLength(resume, job);
  const r = resume, j = job, rl = r.toLowerCase();
  const skills = Object.entries(SKILLS).filter(([, s]) => has(j, s));
  const freq = new Map<string, number>();
  for (const w of words(j)) { const s = stem(w); if (s.length > 3 && !STOP.has(w)) freq.set(s, (freq.get(s) ?? 0) + 1); }
  const extra = [...freq].filter(([w, n]) => n >= 2 && !skills.some(([k]) => k.includes(w))).map(([w]) => w).slice(0, 8);
  const rStems = new Set(words(r).map(stem));
  const kHit = skills.filter(([, s]) => has(r, s)).map(([k]) => k), kMiss = skills.filter(([, s]) => !has(r, s)).map(([k]) => k);
  const eHit = extra.filter(w => rStems.has(w)), eMiss = extra.filter(w => !eHit.includes(w));
  const kTot = skills.length + extra.length, kSc = kTot ? (kHit.length + eHit.length) / kTot : 1;

  const reqs = requirements(j), lines = evidenceLines(r);
  const coverage: Coverage[] = reqs.map((q, i) => {
    let best: string | null = null, bs = 0, by: Coverage['by'] = 'words';
    lines.forEach((b, k) => {
      const w = overlap(q, b), m = sims?.[i]?.[k] != null ? fromCosine(sims[i]![k]!) : 0;
      const s = Math.max(w, m);
      if (s > bs) { bs = s; best = b; by = m > w ? 'meaning' : 'words'; }
    });
    // A requirement that names a skill the resume never shows is at most Partial, so it cannot read Strong while the
    // same skill is listed as a missing keyword (real-world pass: "communication").
    const lacks = skills.some(([k, syn]) => has(q, syn) && kMiss.includes(k));
    const score = lacks ? Math.min(bs, 0.54) : Math.min(1, bs);
    return { requirement: q, evidence: best, score, match: matchOf(score), by };
  });
  const cSc = coverage.length ? coverage.reduce((s, c) => s + (c.match === 'Strong' ? 1 : c.match === 'Partial' ? 0.5 : 0), 0) / coverage.length : 1;

  const secs: [string, boolean][] = [
    ['Contact', /@/.test(r) && /\d{6,}/.test(r.replace(/\D/g, ''))], ['Summary', /summary|profile|about/i.test(r)],
    ['Experience', /experience|employment|work history/i.test(r)], ['Education', /education|degree|b\.?tech|bachelor|university/i.test(r)],
    ['Skills', /skills/i.test(r)],
  ];
  const sHit = secs.filter(s => s[1]).length, sSc = sHit / secs.length;
  const bullets: Bullet[] = bulletLines(r).map(b => ({ text: b, strongVerb: VERBS.test(b), hasNumber: /\d/.test(b), words: b.split(/\s+/).length }));
  const bSc = bullets.length ? bullets.reduce((s, x) => s + (x.strongVerb ? 0.5 : 0) + (x.hasNumber ? 0.5 : 0), 0) / bullets.length : 0;
  const titleLine = j.split('\n')[0]!.trim(), tw = words(titleLine.toLowerCase()).filter(w => !STOP.has(w) && w.length > 2);
  const tSc = tw.length ? tw.filter(w => rl.includes(w)).length / tw.length : 1;

  const strong = coverage.filter(c => c.match === 'Strong').length, partial = coverage.filter(c => c.match === 'Partial').length;
  const raw: [string, number, number, string][] = [
    ['Keywords', 35, kSc, `${kHit.length + eHit.length} of ${kTot} job keywords found`],
    ['Requirement coverage', 25, cSc, `${strong} strong, ${partial} partial of ${coverage.length}`],
    ['Sections', 15, sSc, `${sHit} of 5 standard sections`],
    ['Bullet quality', 15, bSc, `${bullets.filter(b => b.strongVerb && b.hasNumber).length} of ${bullets.length} bullets have a strong verb and a number`],
    ['Job title', 10, tSc, `Title words from “${titleLine}”`],
  ];
  const parts = raw.map(([name, weight, share, why]) => ({ name, weight, share, points: Math.round(weight * share), why }));
  const score = Math.round(raw.reduce((s, p) => s + p[1] * p[2], 0));
  return {
    score, verdict: score >= 75 ? 'Strong fit' : score >= 50 ? 'Partial fit' : 'Weak fit', parts,
    keywords: { hit: [...kHit, ...eHit], miss: [...kMiss, ...eMiss] }, coverage, bullets, meaning: !!sims,
  };
}

/** Cosines between each requirement and each evidence line, from blink-8M in the worker. */
export async function meaningSims(ctx: Ctx, resume: string, job: string): Promise<number[][]> {
  const reqs = requirements(job), lines = evidenceLines(resume);
  if (!reqs.length || !lines.length) return reqs.map(() => []);
  const { vectors } = await ctx.run('static-embed', { op: 'embed', texts: [...reqs, ...lines] });
  const R = vectors.slice(0, reqs.length), L = vectors.slice(reqs.length);
  return R.map(a => L.map(b => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return Math.round(s * 1e4) / 1e4; }));
}

/** What an ATS would warn about in the text it extracted. */
export function parseWarnings(text: string): string[] {
  const w: string[] = [];
  if (text.trim().length < 200) w.push('Very little text found. If this is a scanned or image PDF, an ATS cannot read it.');
  if (/\t|\|/.test(text)) w.push('Tables or tab layouts found; columns may be read out of order.');
  if (!/@/.test(text)) w.push('No email address found in the extracted text.');
  return w;
}

/** Text of a resume file: a PDF's text layer (pdf.js), or a .txt or .md file. */
export async function resumeText(ctx: Ctx, f: { name: string; bytes: ArrayBuffer }): Promise<string> {
  if (f.name.toLowerCase().endsWith('.pdf')) {
    const r = await ctx.run('pdfjs', { op: 'text', pdf: f.bytes });
    return (r.text ?? []).join('\n').trim();
  }
  if (/\.(txt|md)$/i.test(f.name)) return new TextDecoder().decode(f.bytes).trim();
  throw new ToolError('Load a PDF, .txt or .md resume. Word files are not supported yet.');
}

export const Options = z.object({ job: z.string().max(MAX_CHARS), resume: z.string().max(MAX_CHARS).optional(), meaning: z.boolean().default(false) }).strict();
export type Options = z.input<typeof Options>;

export const ats: ToolDef<Options> = {
  id: 'ats',
  engines: ['pdfjs', 'static-embed'],
  accepts: ['.pdf', 'application/pdf', '.txt', '.md', 'text/plain', 'text/markdown'],
  limits: { maxBytes: 20 * 1048576, maxFiles: 1 },
  optionsSchema: Options as z.ZodType<Options>,
  async pipeline(ctx, files, opts) {
    const o = Options.parse(opts);
    const f = files[0];
    if (f && f.size > this.limits.maxBytes) throw new ToolError('Resumes over 20 MB are too large.');
    const resume = f ? await resumeText(ctx, f) : (o.resume ?? '');
    if (!resume.trim()) throw new ToolError('Add a resume.');
    if (!o.job.trim()) throw new ToolError('Add a job description.');
    const rep = analyse(resume, o.job, o.meaning ? await meaningSims(ctx, resume, o.job) : undefined);
    return {
      files: [],
      message: `Score ${rep.score}/100: ${rep.verdict.toLowerCase()}.`,
      kind: rep.score >= 75 ? 'ok' : 'warn',
      stats: Object.fromEntries([['score', rep.score], ...rep.parts.map(p => [p.name, p.points])]),
    };
  },
};
