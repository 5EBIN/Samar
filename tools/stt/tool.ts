// Speech to text is a preview (HANDOFF §15, Phase 4): the page describes the engine; no engine runs yet.
import { z } from 'zod';
import { ToolError, type ToolDef } from '../types';

export const Options = z.object({}).strict();
export const stt: ToolDef<z.infer<typeof Options>> = {
  id: 'stt',
  engines: [],
  accepts: ['audio/', 'video/'],
  limits: { maxBytes: 200 * 1048576, maxFiles: 1 },
  optionsSchema: Options,
  async pipeline() { throw new ToolError('This tool is a preview and does not run yet.'); },
};
