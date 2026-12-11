import { describe, expect, it } from 'vitest';
import { blurimg, rectOf, SAMPLE_BOXES } from '@/tools/blurimg/tool';
import { blurShrink, cleanBoxes, MAX_BOXES, pixBlock, type Box } from '@/engines/canvas';
import { fakeCtx, inFile, solidPng, TINY_JPEG } from '../../helpers-tools';

const shot = inFile('Screenshot 1.png', solidPng(4, 4), 'image/png');

describe('Blur and redact', () => {
  it('sends the boxes in image pixels and names the copy', async () => {
    const seen: Record<string, unknown>[] = [];
    const ctx = fakeCtx({ 'canvas:redact': i => ({ bytes: i.type === 'image/png' ? solidPng(4, 4) : TINY_JPEG.slice(), width: 4, height: 4, type: i.type }) }, seen);
    const a = await blurimg.pipeline(ctx, [shot], { boxes: [[1, 1, 2, 2, 'black']], format: 'png' });
    expect(seen[0]).toMatchObject({ op: 'redact', boxes: [[1, 1, 2, 2, 'black']], type: 'image/png', quality: undefined });
    expect(a.files[0]!.name).toBe('Screenshot 1-redacted.png');
    expect([a.kind, a.message]).toEqual(['ok', 'Saved with 1 box hidden and no photo metadata.']);
    const b = await blurimg.pipeline(ctx, [shot], { boxes: SAMPLE_BOXES, format: 'jpeg' });
    expect(seen[1]).toMatchObject({ type: 'image/jpeg', quality: 0.9 });
    expect(b.files[0]!.name).toBe('Screenshot 1-redacted.jpg');
    expect(b.kind).toBe('warn');
    expect(b.message).toContain('use solid boxes for text');
  });
  it('refuses no boxes, bad boxes and other files', async () => {
    const ctx = fakeCtx({});
    await expect(blurimg.pipeline(ctx, [shot], { boxes: [], format: 'png' })).rejects.toThrow('Add at least one box.');
    await expect(blurimg.pipeline(ctx, [shot], { boxes: [[0, 0, NaN, 3, 'black']], format: 'png' })).rejects.toThrow();
    await expect(blurimg.pipeline(ctx, [shot], { boxes: [[0, 0, 3, 3, 'erase' as never]], format: 'png' })).rejects.toThrow();
    await expect(blurimg.pipeline(ctx, [shot], { boxes: Array.from({ length: MAX_BOXES + 1 }, () => [0, 0, 3, 3, 'black'] as Box), format: 'png' })).rejects.toThrow();
    await expect(blurimg.pipeline(ctx, [inFile('a.pdf', new Uint8Array(3), 'application/pdf')], { boxes: SAMPLE_BOXES, format: 'png' })).rejects.toThrow('not a supported file');
  });
  it('makes a rectangle from any two corners', () => {
    expect(rectOf([10, 20], [4, 5])).toEqual([4, 5, 6, 15]);
    expect(rectOf([1, 1], [1, 1])).toEqual([1, 1, 0, 0]);
  });
});

describe('Canvas engine boxes', () => {
  it('clamps boxes to the image and drops tiny ones', () => {
    expect(cleanBoxes(100, 50, [[-10, -10, 30, 30, 'pix'], [90, 40, 50, 50, 'blur'], [10, 10, 1, 40, 'black'], [200, 0, 10, 10, 'black']]))
      .toEqual([[0, 0, 20, 20, 'pix'], [90, 40, 10, 10, 'blur']]);
  });
  it('refuses boxes that are not numbers or have an unknown style', () => {
    expect(() => cleanBoxes(10, 10, [[0, 0, Infinity, 2, 'black']])).toThrow('A box is not valid.');
    expect(() => cleanBoxes(10, 10, [[0, 0, 2, 2, 'x' as never]])).toThrow('A box is not valid.');
    expect(() => cleanBoxes(10, 10, Array.from({ length: MAX_BOXES + 1 }, () => [0, 0, 2, 2, 'black'] as Box))).toThrow(`At most ${MAX_BOXES} boxes.`);
  });
  it('makes pixel blocks and blur coarser as the box grows', () => {
    expect([pixBlock(20, 20), pixBlock(300, 120), blurShrink(20, 20), blurShrink(300, 120)]).toEqual([8, 20, 12, 30]);
  });
});
