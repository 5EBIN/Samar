// Customer-review cue phrases that read as negative before VADER sees the comment (Sebin, item 3, 2026-12-15).
// VADER scores words one by one, so a complaint written with friendly words ("Support never replied", "did not fix
// the problem") can come out positive. These hand-written patterns catch the common shapes of a complaint: negated
// positives, things that never happened, money taken or kept, a booking cancelled on the customer.
// Written for this project from the review shapes in Sebin's list; no outside word lists.
const NEG: RegExp[] = [
  // Things that never happened.
  /\bnever (?:repl(?:y|ies|ied)|answers?|answered|respond(?:s|ed)?|arrived?|came|shows? up|showed up|turns? up|turned up|calls?(?: me)? back|called(?: me)? back|got back|gets back|heard back|received|refunded|fixed)\b/,
  /\b(?:nobody|no one|no-one) (?:answers?|answered|replie[sd]|reply|got back|gets back|called|calls|came|turned up|showed up|helped|cares?|cared)\b/,
  // Negated positives and failed fixes.
  /\b(?:did ?n[o']t|does ?n[o']t|do not|don't|was ?n[o']t|were ?n[o']t|could ?n[o']t|could not|can ?n[o']t|cannot|would ?n[o']t|would not|wo ?n[o']t|will not) (?:even )?(?:fix|repair|solve|work|help|arrive|reply|respond|answer|refund|turn up|show up|call(?: me)? back|listen|care|honou?r)\b/,
  /\bnot (?:helpful|useful|worth|working|fixed|happy|satisfied|impressed|good enough|as described|as advertised|clean|recommended)\b/,
  /\b(?:would|could|will|do|can) ?n[o']?t recommend\b|\b(?:would|could|will|do|can) not recommend\b/,
  // Waiting and chasing.
  /\bstill (?:waiting|no |not |has ?n[o']t|have ?n[o']t|broken|missing)\b/,
  /\b(?:no|zero) (?:refund|reply|response|answer|apology|call ?back)\b/,
  // Money.
  /\bover-?charged\b|\bcharged (?:me )?twice\b|\bdouble[- ]charged\b|\bkept (?:charging|taking)\b|\brip-?off\b|\bwaste of (?:money|time)\b/,
  // Cancelled on the customer, broke soon after.
  /\bcancell?ed on (?:me|us)\b|\b(?:stopped working|broke|fell apart) (?:after|within)\b/,
  /\bnever again\b/,
];

/** The first cue phrase found in a comment, or null. Case and curly apostrophes are folded first. */
export function negCue(text: string): string | null {
  const s = text.toLowerCase().replace(/[’‘]/g, "'");
  for (const r of NEG) { const m = r.exec(s); if (m) return m[0]; }
  return null;
}
