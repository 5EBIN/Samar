import { describe, expect, it } from 'vitest';
import { check, lint, RULES, SAMPLE as LINT_SAMPLE, structure } from '@/tools/lint/tool';
import { MAX_DEPTH, parseSchema, SAMPLE, schema, toPrompt } from '@/tools/schema/tool';
import { nodeCtx } from '../../helpers-tools';

describe('Prompt linter', () => {
  it('scores the demo sample as vague, with the same rules as the demo', () => {
    const r = check(LINT_SAMPLE);
    expect(RULES.map(x => x.name)).toEqual(['Role', 'Output format', 'Length limit', 'Context', 'Example', 'Specific words', 'One main task', 'Calm tone', 'Clean text']);
    expect(r.results.filter(x => !x.ok).map(x => x.rule.name)).toEqual(['Role', 'Output format', 'Length limit', 'Context', 'Example', 'Specific words']);
    expect(r.score).toBe(33);
    expect(r.verdict).toBe('Vague');
  });
  it('passes a well-formed prompt', () => {
    const t = 'You are a senior editor. Context: this is for our customers because they skim. Rewrite the text below as 5 bullets, under 80 words. Example: "- Ships in 2 days".';
    const r = check(t);
    expect(r.results.filter(x => !x.ok)).toEqual([]);
    expect(r.score).toBe(100);
    expect(r.verdict).toBe('Strong');
  });
  it('flags shouting and hidden characters, and the verdict bands match the demo', () => {
    expect(check('DO THIS NOW!!!').results.find(x => x.rule.name === 'Calm tone')!.ok).toBe(false);
    expect(check('Hello⁦there').results.find(x => x.rule.name === 'Clean text')!.ok).toBe(false);
    expect(check('Hello​there').results.find(x => x.rule.name === 'Clean text')!.ok).toBe(false);
    // 7 of 9 = 78 is Strong, 4 of 9 = 44 is Vague, 5 of 9 = 56 is Needs work
    expect(check('You are an editor. Return JSON, under 50 words, for our team.').verdict).toBe('Strong');
  });
  it('builds the structure from the first sentence, without hidden characters', () => {
    expect(structure(LINT_SAMPLE)).toContain('Task: Write something good about our new app for social media, make it interesting etc.');
    expect(structure('')).toContain('Task: [one clear task].');
    expect(structure('Sum​ up this. Then more')).toContain('Task: Sum up this.');
  });
  it('the pipeline reports the score, refuses empty and oversized text', async () => {
    const r = await lint.pipeline(nodeCtx, [], { text: LINT_SAMPLE });
    expect(r.message).toBe('Score 33/100: vague, with 6 things to fix.');
    expect(r.kind).toBe('warn');
    await expect(lint.pipeline(nodeCtx, [], { text: '  ' })).rejects.toThrow('Paste a prompt to check.');
    await expect(lint.pipeline(nodeCtx, [], { text: 'x'.repeat(100_001) })).rejects.toThrow('longer than 100,000 characters');
  });
});

describe('JSON schema to prompt', () => {
  it('gives the demo\'s prompt for the demo sample', () => {
    const r = toPrompt(parseSchema(SAMPLE));
    expect(r.prompt).toBe(`Extract the information from the input below and return ONLY valid JSON for "Resume".
No prose, no code fences.

Fields:
- name: string (required)
- email: string (required) — work email
- skills: array of string (required)
- experience: array of object
- experience[].company: string
- experience[].role: string
- experience[].years: number

Rules:
- Use null for anything not present. Never invent values.
- Keep types exact (numbers are numbers).

Shape:
{
  "name": "…",
  "email": "…",
  "skills": [
    "…"
  ],
  "experience": [
    {
      "company": "…",
      "role": "…",
      "years": 0
    }
  ]
}

Input:
{{input}}`);
    expect(r.fields).toBe(7);
  });
  it('follows local $refs, names enums, nullable types and formats', () => {
    const r = toPrompt({
      type: 'object', required: ['status'],
      properties: { status: { enum: ['open', 'closed'] }, when: { type: ['string', 'null'], format: 'date' }, home: { $ref: '#/$defs/Address' }, other: { $ref: 'https://example.com/x.json' } },
      $defs: { Address: { type: 'object', properties: { city: { type: 'string' } } } },
    });
    expect(r.prompt).toContain('- status: one of "open", "closed" (required)');
    expect(r.prompt).toContain('- when: string or null (date)');
    expect(r.prompt).toContain('- home: object\n- home.city: string');
    expect(r.prompt).toContain('- other: see https://example.com/x.json');
    expect(r.prompt).toContain('"status": "open"');
    expect(r.prompt).toContain('"home": {\n    "city": "…"\n  }');
    expect(r.prompt).toContain('for "the object"');
  });
  it('stops on a schema that refers to itself, and on deep nesting', () => {
    const self = toPrompt({ type: 'object', properties: { node: { $ref: '#/$defs/N' } }, $defs: { N: { type: 'object', properties: { next: { $ref: '#/$defs/N' } } } } });
    expect(self.prompt).toContain('- node.next: repeats N');
    let deep: Record<string, unknown> = { type: 'string' };
    for (let i = 0; i < 40; i++) deep = { type: 'object', properties: { a: deep } };
    const r = toPrompt(deep);
    expect(r.fields).toBeLessThanOrEqual(MAX_DEPTH + 1);
  });
  it('refuses what is not a schema, with a plain message', () => {
    expect(() => parseSchema('{bad')).toThrow('That is not valid JSON');
    expect(() => parseSchema('[1,2]')).toThrow('A JSON Schema is an object');
    expect(() => parseSchema('x'.repeat(200_001))).toThrow('longer than 200,000 characters');
  });
  it('the pipeline writes the prompt file; text stays text', async () => {
    const r = await schema.pipeline(nodeCtx, [], { text: JSON.stringify({ title: '<img src=x onerror=alert(1)>', properties: { a: { type: 'string' } } }) });
    expect(r.files[0]!.name).toBe('schema-prompt.txt');
    expect(new TextDecoder().decode(r.files[0]!.bytes)).toContain('ONLY valid JSON for "<img src=x onerror=alert(1)>"');
    expect(r.message).toBe('Prompt ready for "<img src=x onerror=alert(1)>", with 1 field.');
  });
});

describe('prompt linter: prompts not in English', () => {
  it('flags a prompt with letters but no Latin ones, and nothing else', async () => {
    const { notEnglish } = await import('@/tools/lint/tool');
    expect(notEnglish('أنت محرر. أعد كتابة النص التالي في خمس نقاط.')).toBe(true);
    expect(notEnglish('आप एक संपादक हैं।')).toBe(true);
    expect(notEnglish('You are an editor. أعد كتابة النص')).toBe(false);
    expect(notEnglish('')).toBe(false);
    expect(notEnglish('123 456')).toBe(false);
  });
});
