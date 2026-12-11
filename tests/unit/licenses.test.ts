import { describe, expect, it } from 'vitest';
import { allowedExpr } from '../../scripts/license-check.mjs';

describe('licence allow-list', () => {
  it.each(['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', 'OFL-1.1', 'CC0-1.0', '(MIT OR GPL-3.0)', 'Apache-2.0 AND MIT', '(MPL-2.0 OR Apache-2.0)'])('allows %s', l => expect(allowedExpr(l)).toBe(true));
  it.each(['GPL-3.0', 'AGPL-3.0-only', 'LGPL-3.0-or-later', 'CC-BY-NC-4.0', 'MIT AND GPL-2.0', 'UNKNOWN', 'SSPL-1.0'])('refuses %s', l => expect(allowedExpr(l)).toBe(false));
});
