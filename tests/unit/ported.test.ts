// The ported-tool list, the UI map and the tool manifests stay in step, and every manifest passes zod (security check 3).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { PORTED_IDS } from '@/tools/ported-ids';
import { ToolMeta } from '@/tools/types';
import { ENGINES } from '@/engines';
import { DOM_ENGINES } from '@/engines/dom';
import { read, readJson } from '../helpers';

const manifest = readJson<{ tools: { id: string; legacyId?: string }[] }>('manifest/tools.json');
const uiMap = [...read('tools/ported.tsx').matchAll(/^\s+(\w+): dynamic\(\(\) => import\('\.\/(\w+)\/ui'\)\)/gm)].map(m => [m[1], m[2]]);

describe('ported tools', () => {
  it('the UI map matches PORTED_IDS', () => {
    expect(uiMap.map(([id]) => id).sort()).toEqual([...PORTED_IDS].sort());
    for (const [id, dir] of uiMap) expect(dir).toBe(id);
  });
  it('a tool has no legacyId exactly when it is ported', () => {
    const noLegacy = manifest.tools.filter(t => !t.legacyId).map(t => t.id).sort();
    expect(noLegacy).toEqual([...PORTED_IDS].sort());
    for (const t of manifest.tools) if (t.legacyId) expect(t.legacyId).toBe(t.id);
  });
  it.each([...PORTED_IDS])('%s is in the registry, has a valid manifest and only allowed engines', async id => {
    expect(manifest.tools.map(t => t.id)).toContain(id);
    expect(fs.existsSync(`tools/${id}/tool.ts`)).toBe(true);
    const mod = await import(`../../tools/${id}/tool.ts`) as Record<string, unknown>;
    const def = mod[id] as { id: string; engines: string[] };
    expect(def.id).toBe(id);
    ToolMeta.parse({ id: def.id, engines: def.engines, accepts: (def as never as { accepts: string[] }).accepts, limits: (def as never as { limits: unknown }).limits });
    for (const e of def.engines) expect([...Object.keys(ENGINES), ...Object.keys(DOM_ENGINES)]).toContain(e);
  });
});
