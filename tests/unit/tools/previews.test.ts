// OCR, the background remover and speech to text are previews (HANDOFF §15, Phase 4): no engine, and the pipeline refuses.
import { describe, expect, it } from 'vitest';
import { bgremove } from '@/tools/bgremove/tool';
import { ocr } from '@/tools/ocr/tool';
import { stt } from '@/tools/stt/tool';
import { accepts } from '@/tools/types';
import { nodeCtx } from '../../helpers-tools';

describe.each([ocr, bgremove, stt])('$id preview', t => {
  it('names no engine and refuses to run', async () => {
    expect(t.engines).toEqual([]);
    await expect(t.pipeline(nodeCtx, [], {})).rejects.toThrow('This tool is a preview and does not run yet.');
  });
});
it('each preview accepts the files its demo did', () => {
  expect(accepts(ocr.accepts, { name: 'scan.PDF', type: '' })).toBe(true);
  expect(accepts(ocr.accepts, { name: 'a.png', type: 'image/png' })).toBe(true);
  expect(accepts(bgremove.accepts, { name: 'a.mp3', type: 'audio/mpeg' })).toBe(false);
  expect(accepts(stt.accepts, { name: 'a.mp4', type: 'video/mp4' })).toBe(true);
});
