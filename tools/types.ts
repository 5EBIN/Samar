// Tool contract (HANDOFF §4.2): a manifest plus a pipeline of engine calls. A tool never imports a library.
import { z } from 'zod';
import type { AnyEngineId, AnyInput, AnyOutput } from '@/engines/all';

export type Ctx = {
  run<K extends AnyEngineId>(id: K, input: AnyInput<K>, onProgress?: (p: number) => void): Promise<AnyOutput<K>>;
};
export type InFile = { name: string; type: string; size: number; bytes: ArrayBuffer };
export type OutFile = { name: string; type: string; bytes: Uint8Array };
export type ToolResult = { files: OutFile[]; message: string; kind?: 'ok' | 'warn'; stats?: Record<string, number>;
  /** Character ranges of the first file's text to show as unsure (OCR: words read with low confidence). Display only. */
  marks?: { start: number; end: number; conf: number }[] };

export const ToolMeta = z.object({
  id: z.string().regex(/^[a-z0-9]+$/),
  engines: z.array(z.string()),
  accepts: z.array(z.string()),
  limits: z.object({ maxBytes: z.number().int().positive(), maxFiles: z.number().int().positive(), maxPages: z.number().int().positive().optional() }),
});
export type ToolMeta = z.infer<typeof ToolMeta>;

export interface ToolDef<Opts> extends ToolMeta {
  optionsSchema: z.ZodType<Opts>;
  pipeline(ctx: Ctx, input: InFile[], opts: Opts, onProgress?: (p: number) => void): Promise<ToolResult>;
}

export class ToolError extends Error { constructor(m: string) { super(m); this.name = 'ToolError'; } }

/** Checks the input against the tool's limits and accepted types before any engine runs. */
export function checkInput(t: ToolMeta, files: InFile[]) {
  if (files.length > t.limits.maxFiles) throw new ToolError(`At most ${t.limits.maxFiles} files.`);
  const total = files.reduce((s, f) => s + f.size, 0);
  if (total > t.limits.maxBytes) throw new ToolError(`Files over ${Math.round(t.limits.maxBytes / 1048576)} MB in total are too large for this tab.`);
  for (const f of files) if (!accepts(t.accepts, f)) throw new ToolError(`${f.name} is not a supported file.`);
}
export const accepts = (list: string[], f: { name: string; type: string }) =>
  list.some(a => a.startsWith('.') ? f.name.toLowerCase().endsWith(a) : a.endsWith('/') ? f.type.startsWith(a) : f.type === a);
