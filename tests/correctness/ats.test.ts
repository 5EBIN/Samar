// Part 5: the ATS checker on 10 resumes with known issues (fixtures/resumes.ts); all found, no false alarms.
import { describe, expect, it } from 'vitest';
import { analyse, parseWarnings, SAMPLE_JOB } from '@/tools/ats/tool';
import { BASE, NONE, RESUMES, type Issues } from './fixtures/resumes';
import { recorder } from './record';

const rec = recorder('ats');
function issues(text: string): Issues {
  const r = analyse(text, SAMPLE_JOB);
  const sections = Number(/^(\d) of 5/.exec(r.parts.find(p => p.name === 'Sections')!.why)![1]);
  return { missingKeywords: [...r.keywords.miss].sort(), sections, weakVerb: r.bullets.filter(b => !b.strongVerb).length, noNumber: r.bullets.filter(b => !b.hasNumber).length, warnings: parseWarnings(text) };
}

describe('ATS and resume checker', () => {
  it('reports nothing on the clean resume, and exactly the known issues on each of the 10', () => {
    const bad: string[] = [];
    const base = issues(BASE);
    if (JSON.stringify(base) !== JSON.stringify(NONE)) bad.push(`clean resume: ${JSON.stringify(base)}`);
    for (const c of RESUMES) {
      const got = issues(c.text), want = { ...c.issues, missingKeywords: [...c.issues.missingKeywords].sort() };
      if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${c.name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    }
    console.log(bad.join('\n'));
    rec({ tool: 'ATS and resume checker', check: 'a clean resume has no findings; 10 resumes with known issues (missing email, sections, numbers, strong verbs, keywords, tables, scanned text) report exactly those', inputs: 11, pass: 11 - bad.length, fail: bad.length, example: bad.slice(0, 2).join('; ') || undefined });
    expect(bad).toEqual([]);
  });
});
