// Security test 3: zod rejects unknown keys, wrong types and prototype-pollution keys in tool manifests,
// prompt JSON and MDX frontmatter. Every real file parses.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { GuideFrontmatter, LegalFrontmatter, ManifestSchema, PromptSchema, ToolSchema, parseStrict, splitFrontmatter } from '@/lib/content/schema';
import { ROOT, read, readJson } from '../helpers';

const manifest = readJson<{ tools: Record<string, unknown>[] }>('manifest/tools.json');
const tool = manifest.tools[0]!;
const prompt = readJson<Record<string, unknown>>(`prompts/${fs.readdirSync(path.join(ROOT, 'prompts'))[0]}`);
const POLLUTERS = ['__proto__', 'constructor', 'prototype'];
const withKey = (o: Record<string, unknown>, k: string) => JSON.parse(JSON.stringify(o).replace(/^\{/, `{"${k}":{"polluted":true},`));

describe('tool manifest', () => {
  it('the real manifest parses', () => expect(() => parseStrict(ManifestSchema, readJson('manifest/tools.json'), 'tools.json')).not.toThrow());
  it('rejects an unknown key', () => expect(() => parseStrict(ToolSchema, { ...tool, run: 'x' }, 't')).toThrow(/run|Unrecognized/i));
  it('rejects a wrong type', () => expect(() => parseStrict(ToolSchema, { ...tool, preview: 'yes' }, 't')).toThrow());
  it('rejects an engine that is not in the allow-list', () => expect(() => parseStrict(ToolSchema, { ...tool, engines: ['../x'] }, 't')).toThrow());
  it('rejects a route outside the site', () => expect(() => parseStrict(ToolSchema, { ...tool, route: 'https://evil.example/x' }, 't')).toThrow());
  it.each(POLLUTERS)('rejects %s at any depth', k => {
    expect(() => parseStrict(ToolSchema, withKey(tool, k), 't')).toThrow(/forbidden key/);
    expect(() => parseStrict(ManifestSchema, { ...readJson<object>('manifest/tools.json'), tools: [withKey(tool, k)] }, 'm')).toThrow(/forbidden key/);
  });
});

describe('prompt JSON', () => {
  it('every prompt file parses', () => {
    for (const f of fs.readdirSync(path.join(ROOT, 'prompts'))) expect(() => parseStrict(PromptSchema, readJson(`prompts/${f}`), f)).not.toThrow();
  });
  it('rejects unknown keys, wrong types and bad variable names', () => {
    expect(() => parseStrict(PromptSchema, { ...prompt, extra: 1 }, 'p')).toThrow();
    expect(() => parseStrict(PromptSchema, { ...prompt, tags: 'a' }, 'p')).toThrow();
    expect(() => parseStrict(PromptSchema, { ...prompt, variables: ['a-b'] }, 'p')).toThrow();
  });
  it.each(POLLUTERS)('rejects %s', k => expect(() => parseStrict(PromptSchema, withKey(prompt, k), 'p')).toThrow(/forbidden key/));
});

describe('MDX frontmatter', () => {
  const src = read('content/guides/merge-csv-files.mdx');
  it('the real files parse', () => {
    for (const dir of ['content/guides', 'content/blog'])
      for (const f of fs.readdirSync(path.join(ROOT, dir))) { const { data } = splitFrontmatter(read(`${dir}/${f}`), f); expect(data.slug).toBe(f.replace(/\.mdx$/, '')); }
    for (const f of fs.readdirSync(path.join(ROOT, 'content/legal'))) expect(() => parseStrict(LegalFrontmatter, { ...splitFrontmatter(read(`content/legal/${f}`), f).data }, f)).not.toThrow();
  });
  it('rejects an unknown key and a wrong type', () => {
    const { data } = splitFrontmatter(src, 'g');
    expect(() => parseStrict(GuideFrontmatter, { ...data, script: 'x' }, 'g')).toThrow();
    expect(() => parseStrict(GuideFrontmatter, { ...data, mins: '5' }, 'g')).toThrow();
  });
  it.each(POLLUTERS)('rejects a %s line', k => {
    expect(() => splitFrontmatter(src.replace('---\n', `---\n${k}: {"x":1}\n`), 'g')).toThrow(/forbidden key|bad frontmatter/);
  });
  it('rejects a nested polluting key inside a JSON value', () => {
    const { data } = splitFrontmatter(src.replace('---\n', '---\nrelated: {"__proto__":{"x":1}}\n').replace(/\nrelated: \[.*\]/, ''), 'g');
    expect(() => parseStrict(GuideFrontmatter, { ...data }, 'g')).toThrow();
  });
  it('rejects duplicate keys and non-JSON values', () => {
    expect(() => splitFrontmatter(src.replace('---\n', '---\nmins: 1\nmins: 2\n'), 'g')).toThrow(/duplicate/);
    expect(() => splitFrontmatter(src.replace('---\n', '---\nfoo: bar()\n'), 'g')).toThrow(/not JSON/);
  });
});
