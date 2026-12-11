// Runs tool pipelines in Node with engines called directly (no worker), so tool logic is tested without a browser.
import { ENGINES, type EngineId } from '@/engines';
import type { Ctx, InFile } from '@/tools/types';

export const nodeCtx: Ctx = {
  run: (id, input, onProgress) => (ENGINES[id as EngineId] as unknown as { run(i: unknown, o: unknown, s?: AbortSignal, p?: (n: number) => void): Promise<never> }).run(input, {}, undefined, onProgress),
};
export const inFile = (name: string, bytes: Uint8Array | ArrayBuffer, type = ''): InFile => {
  const b = bytes instanceof Uint8Array ? bytes.slice().buffer : bytes;
  return { name, type, size: b.byteLength, bytes: b };
};
export async function samplePdf(title: string, pages: number) {
  const r = await nodeCtx.run('pdf-lib', { op: 'sample', title, pages, hue: [0.2, 0.3, 0.4] });
  return inFile(title + '.pdf', r.bytes!, 'application/pdf');
}
