import { describe, expect, it } from 'vitest';
import { formatJson, json, jsonError, locateJsonError, parseJson, SAMPLE, sortKeys, stats } from '@/tools/json/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

const err = (t: string) => { try { JSON.parse(t); } catch (e) { return jsonError(t, e); } return ''; };

describe('JSON formatter', () => {
  it('formats the sample with 2 or 4 spaces or tabs, and minifies', () => {
    const r = formatJson(SAMPLE);
    expect(r.text.split('\n')[1]).toBe('  "tool": "compress-pdf",');
    expect(formatJson(SAMPLE, { indent: '4' }).text.split('\n')[1]).toBe('    "tool": "compress-pdf",');
    expect(formatJson(SAMPLE, { indent: 'tab' }).text.split('\n')[1]).toBe('\t"tool": "compress-pdf",');
    expect(formatJson(r.text, { minify: true }).text).toBe(SAMPLE);
    expect([r.keys, r.depth]).toEqual([8, 2]);
  });
  it('sorts keys at every level, arrays keep their order', () => {
    expect(formatJson('{"b":{"z":1,"a":2},"a":[3,1]}', { sort: true, minify: true }).text).toBe('{"a":[3,1],"b":{"a":2,"z":1}}');
    expect(sortKeys(null)).toBeNull();
  });
  it('keeps numbers exactly as written', () => {
    expect(formatJson('{"id":12345678901234567890,"p":1.50,"e":1E3,"n":-0}', { minify: true }).text).toBe('{"id":12345678901234567890,"p":1.50,"e":1E3,"n":-0}');
    expect(formatJson('{"b":12345678901234567890,"a":1.0}', { sort: true, minify: true }).text).toBe('{"a":1.0,"b":12345678901234567890}');
  });
  it('gives errors with a line and column, for V8, Firefox and Safari wording', () => {
    expect(err('{\n  "a": 1,\n}')).toBe("Expected double-quoted property name (line 3, column 1)");
    expect(err('[1,2')).toBe("Expected ',' or ']' after array element (line 1, column 5)");
    expect(err('{"a":')).toBe('Unexpected end of JSON input (line 1, column 6)');
    expect(jsonError('{"a" 1}', new SyntaxError("JSON.parse: expected ':' after property name in object at line 1 column 6 of the JSON data"))).toBe("Expected ':' after property name in object (line 1, column 6)");
    expect(jsonError('[1,]', new SyntaxError('JSON Parse error: Unexpected comma at the end of array expression'))).toBe('Unexpected comma at the end of array expression (line 1, column 4)');
    expect(jsonError('{"a":1', new SyntaxError('Unexpected end of JSON input'))).toBe('Unexpected end of JSON input (line 1, column 7)');
    expect(jsonError('{"a":}', new SyntaxError('Unexpected token \'}\', "{"a":}" is not valid JSON'))).toBe("Unexpected token '}' (line 1, column 6)");
    expect(() => parseJson('  ')).toThrow('Paste or load some JSON.');
  });
  it('counts keys and depth without recursion and refuses very deep nesting', () => {
    expect(stats([1, { a: { b: [] } }])).toEqual({ keys: 2, depth: 3 });
    expect(stats('x')).toEqual({ keys: 0, depth: 0 });
    const deep = '['.repeat(1500) + ']'.repeat(1500);
    expect(() => formatJson(deep)).toThrow('more than 1000 levels');
  });
  it('keeps a __proto__ key as a plain key', () => {
    expect(formatJson('{"__proto__":{"x":1},"a":2}', { sort: true, minify: true }).text).toBe('{"__proto__":{"x":1},"a":2}');
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
  it('pipeline: a file in, data.json out; invalid JSON is an error with a location', async () => {
    const r = await json.pipeline(fakeCtx({}), [inFile('a.json', new TextEncoder().encode('{"a":[1,2]}'), 'application/json')], { indent: '4' });
    expect(r.files[0]!.name).toBe('data.json');
    expect(new TextDecoder().decode(r.files[0]!.bytes)).toBe('{\n    "a": [\n        1,\n        2\n    ]\n}');
    expect(r.stats).toMatchObject({ keys: 1, depth: 2 });
    await expect(json.pipeline(fakeCtx({}), [], { text: '{"a":1,}' })).rejects.toThrow('(line 1, column 8)');
  });
  it('finds the first error itself where the browser gives no position, and agrees with JSON.parse', () => {
    const cases: [string, number][] = [['{"a":}', 5], ['[1,]', 3], ['{"a":1,}', 7], ['01', 1], ['"\\x"', 2], ['"a\nb"', 2], ['tru', 0], ['[1 2]', 3], ['{"a" 1}', 5], ['', 0], ['[', 1], ['{"a":1}}', 7], ['-', 0], ['1.', 1]];
    for (const [t, at] of cases) expect([t, locateJsonError(t)]).toEqual([t, at]);
    const valid = ['{}', '[]', ' {"a":[1,-2.5e3,true,false,null,"\\u00e9\\n"]} ', '"x"', '0', '[[[]]]', '{"":{"":[]}}'];
    for (const t of valid) { expect(() => JSON.parse(t)).not.toThrow(); expect(locateJsonError(t)).toBe(-1); }
    expect(locateJsonError('['.repeat(100000))).toBe(100000);
  });
});

