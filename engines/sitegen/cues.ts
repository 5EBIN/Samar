// Context-dependent cue words (Sebin, interim upgrade Part 3, 2026-12-16): a cue word counts only when its context
// agrees. Each rule is (cue, needs context A, blocked by context B) and gives one label. An occurrence of the cue is
// blocked when a match of `blockedBy` overlaps it; the rule counts when `needs` (if any) matches the whole text and at
// least one occurrence is not blocked. Each rule has a unit test (tests/unit/sitegen/cues.test.ts) built from `examples`.
export type CueRule = {
  id: string;
  cue: RegExp;
  gives: string;
  needs?: RegExp;
  blockedBy?: RegExp;
  /** Text where the rule counts, and text where it must not. */
  examples: { counts: string[]; blocked: string[] };
};

const STAFF = '(?:chef|head chef|baristas?|doctors?|nurses?|bakers?|coaches|teachers|stylists|team)';
export const CUE_RULES: readonly CueRule[] = [
  { id: 'floor', cue: /\bfloor\b/, gives: 'visit',
    // "floor plan" is a feature of a flat or a plan of a building, not where to find the business (Sebin's example).
    blockedBy: /\bfloor ?plans?\b|\bfloor (tiles?|polish(ing)?|sanding|cleaning)\b/,
    examples: { counts: ['We are on the third floor, take the lift.'], blocked: ['Every flat comes with a floor plan and a balcony.', 'We fit floor tiles and polish marble.'] } },
  { id: 'entrance', cue: /\bentrance\b/, gives: 'visit',
    // "entrance exam" is about tutoring, not a door (Sebin's example).
    blockedBy: /\bentrance (exams?|tests?|fees?)\b/,
    examples: { counts: ['The entrance is on the side street.'], blocked: ['Coaching for the engineering entrance exam.', 'The entrance fee is waived for members.'] } },
  { id: 'plans-pricing', cue: /\bplans?\b/, gives: 'pricing',
    // "plan" means a price plan only next to a period or a bill, and never in "floor plan", "treatment plan" and the like.
    needs: /\b(per (month|year|user|seat)|monthly|yearly|annual(ly)?|billed|subscription)\b/,
    blockedBy: /\b(floor|treatment|meal|lesson|exercise|care|payment|study|business|birth) ?plans?\b/,
    examples: { counts: ['All plans are billed monthly and you can cancel anytime.'], blocked: ['Every flat has a floor plan, billed monthly service charges apply.', 'A treatment plan per month of therapy.', 'Our plans for next year include a second shop.'] } },
  { id: 'across-opposite', cue: /\b(across (the road|from)|next to the|opposite)\b/, gives: 'visit',
    // v4 miss: "baked by the owner's brother across the road" is about the pastries. It counts only when the text opens
    // with it or says "we"/"us"/"located" before it.
    needs: /^(across|next to|opposite)\b|\b(we|we're|us|located)\b[^.]*?\b(across (the road|from)|next to the|opposite)\b/,
    examples: { counts: ['Find us opposite the library.', 'Next to the bank, on the corner.'], blocked: ["Croissants baked by the owner's brother across the road."] } },
  { id: 'our-staff', cue: new RegExp(`\\bour ${STAFF}\\b`), gives: 'team',
    // v4 miss: a staff word after "from", "by", "of" or "with" names who makes an item, not the team.
    blockedBy: new RegExp(`\\b(from|by|of|with) our ${STAFF}\\b`),
    examples: { counts: ['Our baker trained in Lyon.'], blocked: ['A fresh pastry from our baker every morning.'] } },
];

const glob = (r: RegExp) => new RegExp(r.source, r.flags.includes('g') ? r.flags : r.flags + 'g');
/** Does the rule count in this (lower-case) text? */
export function cueCounts(rule: CueRule, t: string): boolean {
  if (rule.needs && !rule.needs.test(t)) return false;
  const blocks = rule.blockedBy ? [...t.matchAll(glob(rule.blockedBy))].map(m => [m.index, m.index + m[0].length] as const) : [];
  for (const m of t.matchAll(glob(rule.cue))) {
    const s = m.index, e = s + m[0].length;
    if (!blocks.some(([a, b]) => a < e && s < b)) return true;
  }
  return false;
}
const BY_ID = new Map(CUE_RULES.map(r => [r.id, r]));
export function cue(id: string, t: string): boolean {
  const r = BY_ID.get(id);
  if (!r) throw new Error(`No cue rule ${id}`);
  return cueCounts(r, t);
}
