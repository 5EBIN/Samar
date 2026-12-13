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

- **Word counter on large text** (fixed 12-13, group 1): counting now runs in a worker with a "Counting…" status, and the page answers a script within 1 s while it counts. Putting 19 MB into the text box itself still blocks the page about 9 s in Chromium (the freeze table below); that is the browser laying out the text, not the count.
- **CSV cleaner and Split a large CSV** block the page about 2 s on the 48 MB file (parsing on the main thread); under the 5 s mark, listed for completeness.
- **ATS at 390 px** (fixed 12-13, group 1): the sticky score bar hides while the inputs or the score are on screen, and the requirement table stacks its cells.
- **PII redactor IBAN** (fixed 12-13, group 1): IBAN is its own kind with the country length and mod-97 check; a bad IBAN gets a note with line, character and reason.
- **LLM cost calculator** treats a negative or empty price as 0 and shows a total with no message.
- **Sample size calculator** silently uses the default when the margin or response rate is 0 (margin 0 → computed at ±5%; response rate 0 → computed at 20%), with no message.
- **JSON schema to prompt** says "Valid schema: 0 fields" for `{"type":"object"}` with no warning that there is nothing to prompt for.
- **Images to PDF** says "Could not read that image." without naming which file.
- **Excel ↔ CSV** on a cut-short .xlsx says "This file is not a ZIP-based file that can be read." (jargon; suggest "This is not an Excel file that can be read. It may be damaged.").
- **Compress PDF** (fixed 12-13, group 1): a result that is not smaller keeps the original and says "Already optimised".
- **Footer** says "Built by the Orchide team." (check against rule 4).
- **Generator: the finance sample copy is gone (Sebin, 12:05 UTC; docs/DECISIONS.md, "Generated pages hold only what the brief gives").** Pages now carry only the brief and any imported CSV: neutral headings, buttons by goal or the brief's own text, an "Add your image" box (or the user's own image) in place of the bar chart, and no stats, quotes, logos, plans or questions unless imported. Every thumbnail and exported page of the 96 sets is checked for sample text, empty sections and off-goal buttons. Still open: mood words match inside other words ("ai" in "campaigns" and "Dubai", "food trucks" → warm, "clinics" → care); I suggest matching at word starts, which waits for your call.
- **Merge CSV** (fixed 12-13, group 1): your files replace the 3 sample files.
- **A file picked before the page has started** is ignored. No person can pick that fast; tests wait for the page.
- **Feedback analyser** misses implied complaints, and its themes for Arabic text are stop words.
- **CSV formula guard** also prefixes negative numbers with `'` (kept: DUET check 7). Leading zeros stay text in every export (12-13, group 1).
- **CES**: the direction of the scale is shown only as a note.
- **ATS** (fixed 12-13, group 1): the intro sentence and nice-to-have lines are not requirements; a requirement naming a skill the resume lacks is at most Partial; GraphQL and "communicate" are known.
- **Long text paste** is slow in headless Chromium (about 9 s for 2,800 lines in any text box). Tests put long text in directly; this is the browser, not the tools.

## Not run here

- `check.mjs site` (tests/e2e/site-check.spec.ts) needs Playwright's own Chromium download, which this environment can't reach; it was already in SKIPPED-CHECKS.md. Everything else ran.

## Changes from the handoff

- Fixtures come from GitHub-hosted copies of openly licensed files, because Wikimedia Commons is not reachable from here (see SOURCES.md and SKIPPED-CHECKS.md). No HEIC file.
- Large files (over 10 MB photo, over 50 MB PDF, 48 MB CSV, 19 MB text) are made on demand from the fetched files by `scripts/real-world-fixtures.mjs --large`, not committed.
- The .docx resume is refused by ATS (mammoth deferred), so chain 5 checks that refusal and runs the PDF resume.

## Instruction-like text found in files

None. No fixture, extracted text, page or tool output contained text that read as an instruction.
