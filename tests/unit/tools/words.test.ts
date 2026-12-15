import { describe, expect, it } from 'vitest';
import { countText, duration, SAMPLE, words } from '@/tools/words/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

describe('Word and character counter', () => {
  it('counts the sample like the demo', () => {
    const c = countText(SAMPLE);
    expect(c.words).toBe(50);
    expect(c.sentences).toBe(5);
    expect(c.paragraphs).toBe(2);
    expect(c.chars).toBe(SAMPLE.length);
    expect(c.noSpaces).toBe(SAMPLE.replace(/\s/g, '').length);
    expect(duration(c.readingSec)).toBe('13 sec');
    expect(duration(c.speakingSec)).toBe('21 sec');
  });
  it('top words: longer than 3 letters, no stop words, case folded, most first, at most 8', () => {
    const c = countText('Privacy matters. privacy PRIVACY tools tools with with with your your the a ' + 'alpha bravo charlie delta echoes foxtrot golfs hotel india'.split(' ').join(' '));
    expect(c.top[0]).toEqual(['privacy', 3]);
    expect(c.top[1]).toEqual(['tools', 2]);
    expect(c.top.map(t => t[0])).not.toContain('with');
    expect(c.top.map(t => t[0])).not.toContain('your');
    expect(c.top).toHaveLength(8);
  });
  it('counts Arabic and Hindi words, and characters as a reader sees them', () => {
    expect(countText('مرحبا بالعالم. كيف حالك؟').words).toBe(4);
    expect(countText('मैं हिंदी में लिखता हूँ।').words).toBe(5);
    const hi = countText('हिंदी');
    expect(hi.chars).toBeLessThan('हिंदी'.length);
    expect(countText('👍🏽 ok').chars).toBe(4);
    expect(countText('👨‍👩‍👧').chars).toBe(1);
  });
  it('counts words as Word and wc do: a hyphenated word, a contraction, a link or an email is one word (group 11 part 5)', () => {
    expect(countText('A state-of-the-art, well-known e-mail tool.').words).toBe(5);
    expect(countText("I don't know.").words).toBe(3);
    expect(countText('Write to hello@example.com or visit https://example.com/path?q=1 today.').words).toBe(7);
    // A link's "?" is not the end of a sentence; real sentence ends still are.
    expect(countText('Visit https://example.com/path?q=1 today. Then call.').sentences).toBe(2);
    // Chinese and Thai keep the segmenter's own word breaks.
    expect(countText('我喜欢喝咖啡').words).toBeGreaterThan(1);
  });
  it('empty text is all zeros; durations switch to minutes after a minute', () => {
    const c = countText('');
    expect([c.words, c.chars, c.sentences, c.paragraphs, c.top.length]).toEqual([0, 0, 0, 0, 0]);
    expect(duration(0)).toBe('0 sec');
    expect(duration(0.2)).toBe('1 sec');
    expect(duration(59.4)).toBe('59 sec');
    expect(duration(150)).toBe('3 min');
  });
  it('pipeline: a text file or pasted text gives counts.json', async () => {
    const r = await words.pipeline(fakeCtx({}), [inFile('essay.txt', new TextEncoder().encode('One two three.'), 'text/plain')], {});
    expect(r.files[0]!.name).toBe('counts.json');
    expect(JSON.parse(new TextDecoder().decode(r.files[0]!.bytes)).words).toBe(3);
    expect((await words.pipeline(fakeCtx({}), [], { text: 'a b' })).stats?.words).toBe(2);
    await expect(words.pipeline(fakeCtx({}), [inFile('a.png', new Uint8Array(1), 'image/png')], {})).rejects.toThrow('not a supported');
  });
});

describe('Word counter: long text counts in the worker (Sebin, 2026-12-13)', () => {
  it('the textcount engine gives the same counts as the page, and refuses bad input', async () => {
    const { textcount, MAX_CHARS } = await import('@/engines/textcount');
    const t = SAMPLE.repeat(2000);
    expect(await textcount.run({ op: 'count', text: t }, {})).toEqual(countText(t));
    await expect(textcount.run({ op: 'nope' } as never, {})).rejects.toThrow('Unknown operation');
    await expect(textcount.run({ op: 'count', text: 1 } as never, {})).rejects.toThrow('Unknown operation');
    await expect(textcount.run({ op: 'count', text: 'x'.repeat(MAX_CHARS + 1) }, {})).rejects.toThrow('Too much text');
    const ac = new AbortController(); ac.abort();
    await expect(textcount.run({ op: 'count', text: 'a' }, {}, ac.signal)).rejects.toThrow('Stopped');
  });
  it('the tool counts through the engine; the page counts short text itself and sends longer text to the worker', async () => {
    const { SYNC_CHARS } = await import('@/tools/words/tool');
    expect(words.engines).toEqual(['textcount']);
    expect(SYNC_CHARS).toBe(50_000);
    const seen: string[] = [];
    const ctx = fakeCtx({ 'textcount:count': i => { seen.push(String(i.text)); return countText(String(i.text)); } });
    const r = await words.pipeline(ctx, [], { text: 'two words' });
    expect(seen).toEqual(['two words']);
    expect(r.stats).toMatchObject({ words: 2 });
    const ui = (await import('node:fs')).readFileSync('tools/words/ui.tsx', 'utf8');
    expect(ui).toMatch(/deferred\.length <= SYNC_CHARS\) \{ setC\(countText\(deferred\)\)/);
    expect(ui).toContain("browserCtx.run('textcount'");
  });
});
