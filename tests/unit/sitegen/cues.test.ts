// One test per context cue rule (Sebin, interim upgrade Part 3): each counts in its own examples and is blocked in the
// others, and the two examples Sebin named go where he said.
import { describe, expect, it } from 'vitest';
import { CUE_RULES, cueCounts } from '@/engines/sitegen/cues';
import { cuePage, cueType } from '@/engines/sitegen/place';

describe('context cue table', () => {
  for (const r of CUE_RULES) it(`${r.id} → ${r.gives}`, () => {
    expect(r.examples.counts.length).toBeGreaterThan(0);
    expect(r.examples.blocked.length).toBeGreaterThan(0);
    for (const x of r.examples.counts) expect(cueCounts(r, x.toLowerCase()), x).toBe(true);
    for (const x of r.examples.blocked) expect(cueCounts(r, x.toLowerCase()), x).toBe(false);
  });
  it('rule ids are unique', () => expect(new Set(CUE_RULES.map(r => r.id)).size).toBe(CUE_RULES.length));
  it('"floor plan" is not directions and not a price plan', () => {
    expect(cueType('Two-bedroom flats with a floor plan you can change.')).not.toBe('visit');
    expect(cuePage('Two-bedroom flats with a floor plan you can change, billed monthly service.', ['home', 'pricing', 'faq', 'visit'])).toBeNull();
  });
  it('"entrance exam" is not directions', () => {
    expect(cueType('Small-group coaching for the entrance exam.')).toBeNull();
    expect(cueType('The entrance is through the car park.')).toBe('visit');
  });
});
