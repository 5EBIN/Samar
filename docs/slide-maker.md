# Slide maker: design (round 12, part 8)

Status: design only, no code. Written 2026-12-16 for Sebin's review. **Approved as a plan by Sebin (round 13, part D,
2026-12-16), to be built after launch**, with the change in section 5 (a dropped picture never changes a slide's type) and
the answers in section 13.

## 1. What it is

A tool that turns an outline into a slide deck in the browser and exports it as PowerPoint (.pptx), PDF and a
single-file HTML deck. Like every Localkit tool, nothing leaves the device: no upload, no server, no model judging
layouts. The deck is regenerated from the outline on every change; slides whose content did not change come out
identical.

Two ways in:

- **Outline**: Markdown, plain text or CSV, typed or loaded from a file (section 4).
- **"Write it with AI"**: the same pattern as the prompt templates. The user fills in topic, audience and length; the
  tool builds a prompt that asks ChatGPT or Claude for an outline in our format, and opens it in a new tab only when the
  user clicks. They paste the answer back. We send nothing; what the user sends there is between them and that service.

## 2. Standing rules this design keeps

- **No model judges layouts.** Models only read text: blink-8M may read a piece of the user's text to suggest what kind
  of slide it is (section 5), never to score, rank or compare layouts or decks. Every layout decision is a written rule.
- **Nothing leaves the device.** Fonts, engines and runtimes are self-hosted; exports carry their fonts.
- **Reuse what we ship.** blink-8M (already cached for users of search and the Website maker), sitegen's families,
  OKLCH colour, artwork, fingerprints and checks, pdf-lib, fflate, the emitter's printer pattern.
- **New downloads over 10 MB or 5 s per use need Sebin's yes.** The only new runtime libraries are PptxGenJS and
  pdf-lib's fontkit, both loaded only when that export is asked for (section 9 gives sizes to measure).
- **Patent watch.** The design-around for US11615233 is in section 6 and is a hard constraint on the layout code.
  Lawyer review before launch.

## 3. What we reuse, and what is new

| Piece | Where it comes from | Used for |
|---|---|---|
| Families, type pairs, OKLCH palettes and harmonies, dark/light | `engines/sitegen` (look.ts, recipes.ts, gen.ts) | The deck's look: one family per deck |
| Seeded artwork (blobs, waves, rings, arches …) | `engines/sitegen/art.ts` | Title, section and image-less slides |
| Fingerprints, "More options" without repeats | `engines/sitegen/compose.ts`, `landing.ts` | Showing different decks; the user picks |
| Checks: contrast, overflow, geometry, axe | `engines/sitegen` checks, `tests/e2e/helpers/page-checks.ts` | Gates on every slide |
| Text → kind of thing | `engines/static-embed` (blink-8M + small heads) | Suggesting a slide type for ambiguous text only |
| Printer pattern (tree → several outputs) | `engines/sitegen/emit.ts` | HTML deck printer, .pptx printer |
| PDF writing | pdf-lib (shipped) + @pdf-lib/fontkit (new, MIT) | PDF export with the deck's fonts embedded |
| Zip with fixed dates | fflate (shipped), `zipFiles` | Byte-identical exports |
| **New: `engines/text-layout`** | written for this tool, shared | Line breaking, balanced titles, fit-to-box, slide splitting |
| **New: `engines/cache`** | written for this tool, shared | Content hashes, change detection, memory + IndexedDB LRU |
| **New: .pptx printer** | PptxGenJS (MIT) | PowerPoint export |

`engines/text-layout` and `engines/cache` are written as shared engines: the landing page generator and the Website
maker can use text-layout for balanced headlines, and cache for their own previews, later.

## 4. Outline format

Markdown is the main format; plain text and CSV map onto it.

```
# Deck title
Subtitle line (optional)

## Slide title
Body lines. A blank line starts a new paragraph.

## Why customers come back
- Same-day appointments
- Parking at the door
- Reminders by text

## "The best clinic I've been to."
— Amira K., patient

## 4,200
patients a year

## How to book
1. Call or message us
2. Pick a time
3. Get a reminder the day before

## Clinic A vs clinic B
| | Us | Typical |
|---|---|---|
| Wait | 10 min | 45 min |
| Evening hours | Yes | No |

## Visits per month
chart: bar
| Month | Visits |
|---|---|
| Jan | 310 |
| Feb | 350 |

## [image] Our new waiting room
(picture dropped into this slide's picture slot in the preview)
```

- `#` is the deck title (title slide); `##` starts a slide; `###` inside a slide is a sub-heading.
- An optional first line `type: quote` (or `number`, `steps`, `comparison`, `chart`, `image`, `list`, `text`,
  `section`) forces the slide type. A forced type always wins (section 6).
- `---` on its own line is a section divider slide; the next `##` title is its name.
- Plain text: blank-line-separated blocks; the first line of each block is its title.
- CSV: columns `slide,type,title,body` (body lines joined with `\n` inside the quoted cell), with the same formula-
  injection guard as every Localkit CSV.

## 5. Slide types, and how a slide gets one

| Type | What the content is | Detected from |
|---|---|---|
| Title | the deck's name | `#` line |
| Section | a divider | `---` line |
| Quote | someone's words | quote marks around the title or body, or a `—` / `-- Name` attribution line |
| Number | one figure that matters | title or first body line is a number with an optional unit/currency/%, and a short label |
| Steps | an ordered sequence | a numbered list |
| List | items of equal weight | a bulleted list |
| Comparison | two or three things side by side | a table with 2–3 value columns and text rows, or "A vs B" in the title with two lists |
| Chart | numbers over categories or time | a table whose value column is all numbers, or a `chart:` line |
| Image | a picture with a caption | `[image]` in the title, or the user's pick in the type dropdown |
| Text | anything else | the fallback |

**A dropped picture only fills a picture slot the slide already has; it never changes the slide's type** (Sebin,
round 13 part D). Image slides come only from `[image]` in the outline or the user's pick. Dropping a picture on a slide
with no picture slot does nothing to its layout and says so ("This slide has no place for a picture. Choose Image in the
slide's type list to add one.").

Detection is a fixed order of written rules over the outline's structure (markup first, then patterns such as a
number with a unit). Only when the rules leave a slide as "Text" does blink-8M read its text and **suggest** Quote, List
or Steps (for example prose that is really three steps). The suggestion shows in the slide's type dropdown as
"Suggested"; the user's pick replaces it. This is the same split as the Website maker's extra text: the model reads the
user's text, the rules lay out the slide.

## 6. Layout rules and the patent design-around (US11615233, "semantic slide autolayouts")

The patent's area is choosing and switching slide layouts automatically from the content. We stay clear of it with
these hard rules, enforced in code and tests:

1. **The slide type comes only from what the content is** (section 5): a quote, a number, steps, a comparison, a
   chart, an image, a list. **Never** from how long the text is, how big a picture is compared with the text, how many
   items there are, or the order of the input.
2. **Each slide type has one layout per family.** The family is chosen for the whole deck (by the user, or one of the
   deck options shown side by side). Within a deck, every Steps slide uses the Steps layout, and so on.
3. **Overflow is handled without changing the layout**: first a smaller font, down to a fixed minimum per role
   (title, body, caption); then the content is split over more slides **with the same layout** ("Steps (1 of 2)",
   "Steps (2 of 2)"), at item or paragraph boundaries (section 7).
4. **No automatic layout switching on edits.** Editing a slide's text never changes its layout. A type changes only if
   the content's nature changes (the user turns a bulleted list into a numbered one, adds quote marks) or the user
   picks a type.
5. **A different layout only when the user picks it** (the type dropdown, or "Try another look" for the whole deck).
6. **Aesthetic checks verify, they don't choose** (section 8): a failed check makes the font smaller or splits the
   slide under rule 3, or is shown to the user; it never selects a different layout.

Tests that guard this are in section 11 (for example: grow a slide's text tenfold and the layout id stays the same).
**A patent lawyer should review this section and the shipped code before launch.**

## 7. Text layout engine (`engines/text-layout`)

All of it is deterministic and works from font metrics, not from rendering, so the same outline gives the same slides
in every browser and in the exports.

- **Metrics**: advance widths and kerning pairs for the four self-hosted families, extracted at build time from the
  woff2 files into a small JSON table per weight (a few KB each), checked against canvas `measureText` in a test.
- **Line breaking: Knuth–Plass** (total-fit, minimum sum of squared badness with penalties for hyphen-less breaks and
  for a last line of one word). Ragged-right for slides: the "stretch" is the line's shortfall, no justification. Falls
  back to first-fit only past a size limit (not expected on slides).
- **Balanced titles**: for titles of two or three lines, pick the break that minimises the difference between line
  lengths (with no orphan word), so titles don't end in one short word.
- **Fit to box**: for a box and a role, search the type scale (the family's modular scale steps) from the design size
  down to the role's minimum; the first size whose Knuth–Plass result fits the box's height wins. Binary search over
  the discrete steps: about four layouts per box.
- **Splitting over slides: dynamic programming.** Content is a sequence of blocks (items, paragraphs, rows). Choose cut
  points that minimise total cost: each slide's cost is its unused space squared plus a large penalty for a slide that
  would need a font below the design size, plus a penalty for splitting a list after one item. Exact for the sizes on a
  slide (dozens of blocks), O(n²).

## 8. Look, decorations and checks

- **Colour**: OKLCH palettes from sitegen, with harmonies (analogous, complementary, split-complementary) computed in
  OKLCH so lightness stays even; contrast checked against WCAG 2.2 (4.5:1 body, 3:1 large text) on every slide.
- **Decorations**: seeded from the slide's content hash. Shapes (dots, rings, small marks) placed by **Poisson-disk
  sampling** (Bridson's algorithm) inside the slide but outside every text and picture box with a margin, so they never
  sit under text. Same seed, same picture.
- **Aesthetic measures as written checks** (no model):
  - *Balance*: the centroid of visual weight (box area × darkness) within a set distance of the slide's optical centre.
  - *Symmetry*: for symmetric layouts (Title, Number, Quote), left/right weight within a tolerance.
  - *Density*: ink coverage of text boxes between a minimum and a maximum.
  - *Alignment*: box edges snap to the family's grid; the number of distinct left edges is at most the layout's own.
  - Plus overflow (no text outside its box), minimum font size, contrast, and the existing geometry checks.

  A failed check triggers rule 3 of section 6 (smaller font, then split) or is reported to the user. Checks never pick a
  layout and never compare decks.

## 9. Exports

| Export | Contents | How |
|---|---|---|
| **.pptx** | One slide per slide; real text boxes (editable), native shapes for decorations, pictures as images, speaker notes from `>` lines, theme colours in the slide master | A .pptx printer on the emitter pattern, calling PptxGenJS. Fonts are named (the four OFL families), and the zip carries the font files and NOTICE.txt, because .pptx font embedding is not reliable across apps |
| **PDF** | One page per slide at 16:9, selectable text, fonts embedded and subset | pdf-lib (shipped) with @pdf-lib/fontkit (MIT, new) for the woff2 → embedded font; text placed from the text-layout engine's own line breaks, so PDF matches the preview |
| **HTML deck** | One file: slides as sections, keyboard and touch navigation, print stylesheet (one slide per page), fonts and pictures inside | The emitter's HTML printer; CSP-clean (no inline event handlers), CC0 output |

Every export is CC0 for what we generate, carries LICENSE.txt and NOTICE.txt, and is byte-identical when made twice
(fixed zip dates, fixed PDF creation date, sorted entries).

**Sizes to measure before building** (both load only when that export is asked for, counted in the route's on-use
budget like Prettier): PptxGenJS (MIT; it bundles JSZip, which is dual MIT/GPL-3.0 and taken under MIT) and
@pdf-lib/fontkit. If either is over 10 MB or 5 s per use on the throttled profile, Sebin decides.

## 10. Cache and change detection (`engines/cache`)

- **Content hash per slide**: SHA-256 over the slide's normalised content, its type, the deck family and seed, the
  engine version and the font-metrics version. The seed for decorations comes from this hash, so an unchanged slide
  draws the same.
- **Merkle tree over the deck**: slides are leaves, sections are inner nodes; comparing roots finds what changed in
  O(changes · log n). Only changed slides are laid out again; the rest come from the cache.
- **Two-level LRU**: in memory (recent slides' layouts and rendered thumbnails) and IndexedDB (layouts across reloads),
  each with a size cap. Keys carry the engine and metrics versions, so an update never reads an old layout.
- **Nothing leaves the device**: IndexedDB is the site's own storage on the user's device, listed in the privacy
  policy's "stored on your device" section and cleared with site data.

## 11. Tests I would write

- **Determinism**: same outline → byte-identical .pptx, PDF and HTML twice; same thumbnails.
- **Stability on edits**: change slide 5 → slides 1–4 and 6–n are byte-identical in every export; the Merkle diff names
  only slide 5.
- **Design-around** (section 6): grow a slide's text tenfold → same layout id, smaller font to the minimum, then more
  slides with the same layout id; shrink a picture, reorder slides or drop a picture on any slide → no type changes; only a forced type or the
  user's pick changes a layout; a test fails if any layout choice reads text length, item count, picture size or
  position.
- **Slide types**: a labelled set of outline snippets per type (rules), with precision ≥ 95% per type as a gate; the
  blink suggestion is measured separately and only ever shown as "Suggested".
- **Text layout**: Knuth–Plass against reference breaks for known paragraphs; balanced titles never leave a one-word
  last line; fit-to-box is monotonic (more text never gives a larger font); the DP split equals brute force on small
  inputs; metrics agree with canvas `measureText` within 0.5 px per line.
- **Checks**: balance, symmetry, density and alignment on hand-made layouts that should pass and fail; contrast on
  every family in light and dark.
- **Exports**: .pptx unzips and its XML validates against the expected parts; text in each slide equals the outline;
  if LibreOffice is available in the test environment, it renders the .pptx to PNG for a visual diff against the
  preview. PDF: pdf.js extracts the same text in the same order; fonts embedded. HTML: axe, the layout gate at 1280
  and 390, keyboard navigation, print to PDF gives one page per slide.
- **Security**: injection strings in titles, bodies, table cells and speaker notes stay text in all three exports; no
  network request during build or export; CSV formula guard.
- **Budgets**: page JS within the route's budget; PptxGenJS and fontkit counted on use only; generation of a 20-slide
  deck under the throttled-laptop time limit we set for the Website maker.
- **Cache**: LRU eviction order, version bump invalidates, IndexedDB unavailable (private mode) falls back to memory.

## 12. Effort estimate

| Phase | Work | Estimate |
|---|---|---|
| 1 | `engines/text-layout` (metrics extraction, Knuth–Plass, balanced titles, fit-to-box, DP split) with tests | 4–5 days |
| 2 | Outline parser (Markdown, text, CSV), slide-type rules, labelled set and gate | 3 days |
| 3 | Ten layouts × the existing families, decorations (Poisson-disk), aesthetic checks | 5–6 days |
| 4 | Tool page: editor, preview, type dropdown with blink suggestion, deck options, "Write it with AI" | 4 days |
| 5 | `engines/cache` (hashes, Merkle diff, memory + IndexedDB LRU) | 2 days |
| 6 | Exports: HTML printer, .pptx printer (PptxGenJS), PDF (pdf-lib + fontkit), determinism | 5–6 days |
| 7 | Browser tests, budgets, guide, licence and patent review notes | 3–4 days |
| | **Total** | **about 26–30 working days**, before lawyer review |

Biggest risks: .pptx fonts in PowerPoint on machines without the four fonts installed (mitigated by shipping the fonts
and naming fallbacks), and matching line breaks exactly between our metrics and PowerPoint's own text engine (PowerPoint
reflows text it opens; the PDF and HTML exports match the preview exactly, the .pptx matches closely).

## 13. Sebin's answers (round 13, part D, 2026-12-16)

1. PptxGenJS and @pdf-lib/fontkit: yes, once measured; the 10 MB / 5 s rule applies, so either one over that needs his
   yes again.
2. 16:9 only at launch.
3. Patent: a lawyer reviews section 6 and the shipped code after phase 3, before any public release.
4. A dropped picture only fills an existing picture slot (section 5).
