'use client';
// Runs a tool's pipeline in the browser: reads files, validates options with zod, calls engines in the worker.
import type { InFile, ToolDef, ToolResult } from '@/tools/types';
import { runEngine } from './engine-client';

export const browserCtx = { run: runEngine };

export async function readFiles(files: File[]): Promise<InFile[]> {
  return Promise.all(files.map(async f => ({ name: f.name, type: f.type, size: f.size, bytes: await f.arrayBuffer() })));
}

export async function runTool<O>(tool: ToolDef<O>, files: File[], opts: O, onProgress?: (p: number) => void): Promise<ToolResult> {
  const parsed = tool.optionsSchema.parse(opts);
  return tool.pipeline(browserCtx, await readFiles(files), parsed, onProgress);
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)) || 'Something went wrong.';
