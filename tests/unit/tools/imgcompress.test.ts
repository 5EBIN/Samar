import { describe, expect, it } from 'vitest';
import { imgcompress } from '@/tools/imgcompress/tool';
import { fakeCtx, inFile } from '../../helpers-tools';

describe('Image compressor', () => {
  const seen: Record<string, unknown>[] = [];
  const ctx = fakeCtx({ 'canvas:encode': i => ({ bytes: new Uint8Array(Math.round(1000 * (i.quality as number))), width: 10, height: 10 }) }, seen);
  const png = inFile('holiday.png', new Uint8Array(2000), 'image/png');

  it('re-encodes at the chosen quality and format and reports the saving', async () => {
    const r = await imgcompress.pipeline(ctx, [png], { quality: 50, format: 'image/webp' });
    expect(seen.at(-1)).toMatchObject({ op: 'encode', type: 'image/webp', quality: 0.5 });
    expect(r.files[0]).toMatchObject({ name: 'holiday.webp', type: 'image/webp' });
    expect(r.stats).toEqual({ before: 2000, after: 500, saved: 75 });
    const j = await imgcompress.pipeline(ctx, [png], { quality: 95, format: 'image/jpeg' });
    expect(j.files[0]!.name).toBe('holiday.jpg');
  });
  it('shows 0% when the output is larger', async () => {
    const r = await imgcompress.pipeline(ctx, [inFile('t.png', new Uint8Array(100), 'image/png')], { quality: 90, format: 'image/jpeg' });
    expect(r.stats!.saved).toBe(0);
  });
  it('validates options and input type', async () => {
    for (const bad of [{ quality: 10, format: 'image/webp' }, { quality: 50, format: 'image/gif' }, { quality: 50.5, format: 'image/webp' }])
      await expect(imgcompress.pipeline(ctx, [png], bad as never)).rejects.toThrow();
    await expect(imgcompress.pipeline(ctx, [inFile('a.txt', new Uint8Array(4), 'text/plain')], { quality: 50, format: 'image/webp' })).rejects.toThrow('not a supported file');
  });
});
