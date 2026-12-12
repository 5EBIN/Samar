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
