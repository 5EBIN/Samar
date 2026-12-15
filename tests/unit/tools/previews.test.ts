// Speech to text is a preview (HANDOFF §15, Phase 4): no engine, and the pipeline refuses. OCR left this list on
// 2026-12-11 and the background remover on 2026-12-15 (group 11; tests/unit/tools/bgremove.test.ts).
import { describe, expect, it } from 'vitest';
import { bgremove } from '@/tools/bgremove/tool';
import { ocr } from '@/tools/ocr/tool';
import { stt } from '@/tools/stt/tool';
import { accepts } from '@/tools/types';
import { nodeCtx } from '../../helpers-tools';

describe.each([stt])('$id preview', t => {
  it('names no engine and refuses to run', async () => {
    expect(t.engines).toEqual([]);
    await expect(t.pipeline(nodeCtx, [], {})).rejects.toThrow('This tool is a preview and does not run yet.');
  });
});
it('OCR and each preview accept the files the demo did', () => {
  expect(accepts(ocr.accepts, { name: 'scan.PDF', type: '' })).toBe(true);
  expect(accepts(ocr.accepts, { name: 'a.png', type: 'image/png' })).toBe(true);
  expect(accepts(bgremove.accepts, { name: 'a.mp3', type: 'audio/mpeg' })).toBe(false);
  expect(accepts(stt.accepts, { name: 'a.mp4', type: 'video/mp4' })).toBe(true);
});
