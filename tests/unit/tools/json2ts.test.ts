import { describe, expect, it } from 'vitest';
import { generate, infer, json2ts, mergeT, pascal, SAMPLE, sing, toSchema } from '@/tools/json2ts/tool';
import { fakeCtx } from '../../helpers-tools';

describe('JSON to TypeScript', () => {
  it('the sample: optional fields, nullable zip, nested interfaces, singular names', () => {
    const r = generate(SAMPLE, 'ts', 'User');
    expect(r.items).toBe(2);
    expect(r.out).toBe([
      'export interface User {\n  id: number;\n  name: string;\n  email: string;\n  phone?: string;\n  address: Address;\n  tags: string[];\n  orders: Order[];\n}',
      'export interface Order {\n  id: string;\n  amount: number;\n  paid: boolean;\n  coupon?: string;\n}',
      'export interface Address {\n  city: string;\n  zip: null | string;\n}',
    ].join('\n\n'));
  });
  it('zod and JSON Schema views', () => {
    const z = generate(SAMPLE, 'zod', 'user').out;
    expect(z).toContain('export const UserSchema = z.object({\n  id: z.number(),');
    expect(z).toContain('  phone: z.string().optional(),');
    expect(z).toContain('    zip: z.union([z.null(), z.string()]),');
    const s = JSON.parse(generate(SAMPLE, 'schema', 'User').out);
    expect(s.title).toBe('User');
    expect(s.required).toEqual(['id', 'name', 'email', 'address', 'tags', 'orders']);
    expect(s.properties.orders.items.required).toEqual(['id', 'amount', 'paid']);
  });
  it('non-object roots, empty arrays, mixed arrays and odd keys', () => {
    expect(generate('[1,"a",null]', 'ts', 'Row').out).toBe('export type Row = number | string | null;');
    expect(generate('{"list":[]}', 'ts', 'X').out).toBe('export interface X {\n  list: unknown[];\n}');
    expect(generate('{"a":[1,"x"]}', 'ts', 'X').out).toBe('export interface X {\n  a: (number | string)[];\n}');
    expect(generate('{"first name":1,"__proto__":{"y":true}}', 'ts', 'X').out).toBe('export interface X {\n  "first name": number;\n  "__proto__": Proto;\n}\n\nexport interface Proto {\n  y: boolean;\n}');
    expect(generate('{"__proto__":1}', 'zod', 'X').out).toContain('  ["__proto__"]: z.number(),');
    expect(toSchema(infer([]))).toEqual({ type: 'array', items: {} });
  });
  it('merges objects inside unions and names clashes apart', () => {
    expect(mergeT(infer({ a: 1 }), infer('x'))).toMatchObject({ k: 'union' });
    const t = generate('{"user":{"a":1},"users":[{"b":2}]}', 'ts', 'User').out;
    expect(t).toContain('export interface User2 {\n  a: number;\n}');
    expect(t).toContain('  users: User3[];');
  });
  it('names: pascal and singular forms', () => {
    expect(['first name', 'zip-code', '9lives', '日本'].map(pascal)).toEqual(['FirstName', 'ZipCode', '_9lives', 'Item']);
    expect(['categories', 'addresses', 'orders', 'class', 'data'].map(sing)).toEqual(['category', 'address', 'order', 'class' + 'Item', 'dataItem']);
  });
  it('errors: invalid JSON with a location, empty input, very deep nesting', () => {
    expect(() => generate('{"a":}', 'ts')).toThrow('(line 1, column 6)');
    expect(() => generate(' ', 'ts')).toThrow('Paste or load');
    expect(() => generate('['.repeat(300) + ']'.repeat(300), 'ts')).toThrow('more than 200 levels');
  });
  it('pipeline: types.ts or schema.json', async () => {
    const r = await json2ts.pipeline(fakeCtx({}), [], { text: '{"a":1}', view: 'schema', root: 'Thing' });
    expect(r.files[0]!.name).toBe('schema.json');
    expect(JSON.parse(new TextDecoder().decode(r.files[0]!.bytes)).title).toBe('Thing');
    expect((await json2ts.pipeline(fakeCtx({}), [], { text: '[{"a":1}]' })).message).toBe('Merged 1 items into one type.');
  });
  it('names an object inside a top-level union Root2, so it does not clash with the Root alias (group 11 part 5)', () => {
    const out = generate('[1, "two", null, {"three": 3}]', 'ts').out;
    expect(out).toContain('export interface Root2 {');
    expect(out).toContain('export type Root = number | string | null | Root2;');
    expect(out.match(/\bRoot\b(?!2)/g)).toHaveLength(1);
  });
});
