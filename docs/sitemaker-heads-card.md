# Model card: Website maker text heads (engines/sitegen/heads.json)

Written 2026-12-17 for Sebin's interim upgrade, Part 1. The heads read one piece of the user's own text and say which
section type and which page it fits. They never score, rank or compare layouts or design candidates.

- **What it is:** two multinomial logistic heads, `section` (9 types) and `page` (7 kinds), over
  blink-8M's 256-number mean vector, hashed word 1–2-grams (2^14 buckets), hashed char_wb 2–4-grams (2^14 buckets)
  and 10 flags (price, time, contact, ends with "?", has "?", digit ratio, 4 length buckets).
  Hashing is MurmurHash3 x86_32, seed 0, over UTF-8 bytes; each hashed block is L2-normalised.
- **Size:** 46,717 bytes of JSON. Weights are int8 with one scale per class, kept for 2,500 (section) and
  800 (page) columns. Limit: 100 KB.
- **Training:** `scripts/sitegen/rows.train.ts` (rows plus blink vectors), then `scripts/sitegen/heads_train.py`
  (scikit-learn 1.10, BSD-3; L2 lbfgs, top-weight columns kept, refitted). C and the column count are picked by
  5-fold cross-validation. Data: Localkit's own hand-written anchors (route.ts) and dev sets
  (`tests/fixtures/sitemaker/sections-dev.json`, `routing-dev.json`, including 42 clinic service and 16 clinic FAQ
  lines added 2026-12-17). No test set (v1 to v6) is read.
- **Calibration:** one temperature per head, fitted on out-of-fold logits of the hand-written dev rows
  (section T = 0.25, page T = 0.8). Threshold: the lowest top probability whose out-of-fold precision on dev rows
  no cue rule catches is at least 98% (Sebin's floor is 95%): section 0.95, page 0.95. Below it the text is "unsure"
  and the user picks.
- **Parity:** `tests/unit/textheads/hash-parity.test.ts` (200 fixed strings: hashes, tokens, flags, buckets, values)
  and `heads-parity.test.ts` (40 dev rows: probabilities within 1e-4).
- **Not built yet:** the plan's other heads (is_offer, is_question, is_testimonial, sentiment, cta, is_tagline, risky,
  item_category) have no labelled text and nothing in the Website maker reads them.
- **Known limits:** see the v6 misses in `tests/unit/sitegen/place-accuracy.test.ts` output and the report to Sebin.
