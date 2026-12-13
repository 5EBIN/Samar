## App bugs

Each was found by this pass, fixed in its own commit with its own test, and the failing test was confirmed before the fix.

| # | Tool | Steps | Expected | Actual (before the fix) | Fix |
|---|---|---|---|---|---|
| 1 | Remove EXIF, Compress to KB, Blur and redact, Image compressor, converter, resize | Open the tool and drop a photo before the sample has finished loading | The dropped photo stays | The sample replaced the photo when it arrived | 59830c6 |
| 2 | Excel ↔ CSV, Organize PDF pages, ZIP (Open) | Same race with their samples | The dropped file stays | The sample replaced it | d63e43a |
| 3 | ATS checker | Job line "5+ years of experience with TypeScript and React" | Requirement shown as written | Shown as "+ years of experience…" (leading number lost) | 0d84dc2 |
| 4 | Landing page generator | Export content CSV, edit, import a feature titled "Reports: weekly" | Title kept | Split at the colon into title "Reports" and text "weekly" | 933d214 |
| 5 | Landing page generator | 5 features in a 3-column grid; a 4-item bento; an odd FAQ in 2 columns | Column counts divide the items (hard rule) | Empty cells in the last row | 1994115 |
| 6 | Image compressor, converter, resize and crop | Compress rocket.jpg, drop a 17 MB PNG, pick "1080 wide", press Save at once | Saves the 1080-wide result | Saved the previous 320 px result while the new one was still being made | 3254cc9 |
| 7 | Merge PDF, Images to PDF, Merge CSV, Portfolio PDF maker | Drop notes.docx together with valid files | A message naming the file that was left out | Dropped silently | 674454a |
| 8 | Join two CSVs, Anonymise a CSV, Excel ↔ CSV (CSV side) | Drop an empty CSV | "x.csv is empty." | No message (Join said only "Add both files.") | 73dc24d |
| 9 | Feedback analyser | Comments in Arabic and Hindi | A note that sentiment reads English only | All shown as Unsure with no note | 348bf1c |
| 10 | Prompt linter | Empty box; a prompt in Arabic | No score for an empty box; a note that the checks read English | Empty box scored 44/100; Arabic scored low with no note | 6bc1d50 |
| 11 | ATS checker | Clear the job description (or the resume) | No score, and a line saying what to add | 70/100 "Partial fit": every 0-of-0 part took full marks | 8d1c95c |

## Findings (not changed; need a decision or are minor)

- **Word counter freezes the page on large text.** 19 MB of text took 13.6 s with the main thread blocked 12.9 s and the tab at about 1.9 GB. Counting runs on the main thread; moving it to the worker would fix the freeze. Leaving the page afterwards took another 17 s with the tab at 3.7 GB (the "word counter: at 390 px" row is that reload). Needs your OK because it changes how the tool runs.
- **CSV cleaner and Split a large CSV** block the page about 2 s on the 48 MB file (parsing on the main thread); under the 5 s mark, listed for completeness.
- **ATS at 390 px**: the sticky "Score 78/100" bar sits over the job description box while you scroll it, and the requirement table is cut at the right edge (it scrolls inside its box, so the page itself does not overflow). Seen in the screenshots; no test catches either.
- **PII redactor has no IBAN kind.** An Arabic sample IBAN came out as "AE[PHONE_2]". Suggest adding IBAN (with checksum) as its own kind.
- **LLM cost calculator** treats a negative or empty price as 0 and shows a total with no message.
- **Sample size calculator** silently uses the default when the margin or response rate is 0 (margin 0 → computed at ±5%; response rate 0 → computed at 20%), with no message.
- **JSON schema to prompt** says "Valid schema: 0 fields" for `{"type":"object"}` with no warning that there is nothing to prompt for.
- **Images to PDF** says "Could not read that image." without naming which file.
- **Excel ↔ CSV** on a cut-short .xlsx says "This file is not a ZIP-based file that can be read." (jargon; suggest "This is not an Excel file that can be read. It may be damaged.").
- **Compress PDF** Strong mode can make a file larger and still offers it.
- **Footer** says "Built by the Orchide team." (check against rule 4).
- **Generator: the finance sample copy shows on every page, and this is the biggest quality problem you'll see in the screenshots.** Only the name, tagline, intro and feature lines come from the brief. Everything else is the demo's finance app: "Trusted by finance teams at", AED/INR/USD bar mock-ups as every picture, "Made for small teams that want their evenings back", a quote about closing March, FAQ about banks and spreadsheets, "Ready when your next close is". A clinic or a café reads as an accounting tool. Lead-goal pages also keep "Start free trial" and a Pricing link. I suggest leaving out any section the brief gives no content for, and wording buttons from the goal (book, visit, contact). Mood words also match inside other words ("ai" in "campaigns" and "Dubai", "food trucks" → warm, "clinics" → care); I suggest matching at word starts. Both change what the generator makes, so they wait for your call.
- **Merge CSV** adds dropped files to the 3 preloaded samples.
- **A file picked before the page has started** is ignored. No person can pick that fast; tests wait for the page.
- **Feedback analyser** misses implied complaints, and its themes for Arabic text are stop words.
- **CSV formula guard** also prefixes negative numbers with `'`.
- **CES**: the direction of the scale is shown only as a note.
- **ATS**: the job's intro sentence counts as a requirement; "communication" is missed while the requirement shows Strong; GraphQL is not in the skills list.
- **Long text paste** is slow in headless Chromium (about 9 s for 2,800 lines in any text box). Tests put long text in directly; this is the browser, not the tools.

## Not run here

- `check.mjs site` (tests/e2e/site-check.spec.ts) needs Playwright's own Chromium download, which this environment can't reach; it was already in SKIPPED-CHECKS.md. Everything else ran.

## Changes from the handoff

- Fixtures come from GitHub-hosted copies of openly licensed files, because Wikimedia Commons is not reachable from here (see SOURCES.md and SKIPPED-CHECKS.md). No HEIC file.
- Large files (over 10 MB photo, over 50 MB PDF, 48 MB CSV, 19 MB text) are made on demand from the fetched files by `scripts/real-world-fixtures.mjs --large`, not committed.
- The .docx resume is refused by ATS (mammoth deferred), so chain 5 checks that refusal and runs the PDF resume.

## Instruction-like text found in files

None. No fixture, extracted text, page or tool output contained text that read as an instruction.
