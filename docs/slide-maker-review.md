# Slide maker: notes for the patent and licence review

For the lawyer's review that Sebin asked for before any public release (docs/slide-maker.md §13.3). The slide maker
is behind the `slides` flag (off); nothing here is live. Branch: `feat/slide-maker`.

## 1. Patent design-around (US11615233, "semantic slide autolayouts")

Each rule of docs/slide-maker.md §6, where the code keeps it, and the test that fails if it breaks.

| §6 rule | Where in the code | Guarding test |
|---|---|---|
| 1. Type comes only from what the content is, never from length, item count, picture size or order | `detectType` in `tools/slides/outline.ts` reads only markers in the outline (quote marks, a leading number, `vs`, a table, `[image]`, list kind). It receives no lengths or sizes. | `outline.test.ts`: "a forced type always wins, and type never depends on length or count"; "slide-type rules reach precision ≥ 95% per type" |
| 2. One layout per type per family | `layoutSlide` in `tools/slides/deck.ts`: `layoutId = family:type`, nothing else goes into it | `deck.test.ts`: "one layout per type per family, and the same input always lays out the same" |
| 3. Overflow: smaller font down to a fixed minimum, then split with the same layout | `fitToBox` in `engines/text-layout/layout.ts` (minimum per role); split parts in `deck.ts` keep the same `layoutId` and show "(1 of 2)" | `deck.test.ts`: "design-around: tenfold text keeps the layout, shrinks to the minimum, then splits with the same layout" |
| 4. No automatic switching on edits | Layout is a pure function of the slide's type, text and the deck look (`layoutDeck`); the cache key is a hash of exactly those (`slideKey`) | `deck.test.ts`: "reordering slides changes no slide's layout"; `cache.test.ts` |
| 5. A different layout only when the user picks it | The type dropdown writes `picks` in `tools/slides/ui.tsx`; a pick is a forced type. "Try another look" changes the look of the whole deck at once, never one slide | `outline.test.ts`: "a forced type always wins…" |
| 6. Checks verify, they don't choose | `checkSlide` in `tools/slides/checks.ts` only returns findings shown to the user; it has no access to layout choice | `deck.test.ts`: "checks catch hand-made bad slides…" |
| Sebin §13.4: a dropped picture only fills an existing slot | `dropPicture` in `ui.tsx` refuses slides with no picture slot. Pictures are not an input of `layoutDeck` at all, so they cannot change a type or layout | by construction (no parameter); browser test drops nothing |

Not built, on purpose: no model chooses, scores, ranks or compares layouts (Sebin's standing rule). The planned blink
"Suggested" label is not built.

Questions for the lawyer:
1. Is reading content markers (quote marks, numbers, a table) to pick one fixed layout per type outside the claims?
2. Is splitting overflow onto more slides with the same layout outside the claims about switching layouts?
3. Is the user's type dropdown plus "Try another look" (deck-wide) acceptable as user choice, not automatic switching?

## 2. Licences of what the slide maker ships

| Part | Licence | Where it runs |
|---|---|---|
| PptxGenJS 4.0.1 | MIT | browser, loaded on first PowerPoint export |
| pdf-lib 1.17.1, @pdf-lib/fontkit 1.1.1 | MIT | browser, on first PDF export; fontkit also at build time for font metrics |
| fflate | MIT | browser, re-zips the .pptx deterministically |
| DM Sans, DM Serif Display, Space Grotesk, IBM Plex Mono (via @fontsource 5.3.0) | SIL OFL 1.1 | self-hosted WOFF; embedded in PDF and HTML exports; TTF copies in the PowerPoint zip with NOTICE.txt carrying each OFL text |
| Output decks | CC0 for Localkit's part (LICENSE.txt in every PowerPoint zip); the user's words and pictures stay theirs | — |

OFL notes for review: the fonts are converted WOFF → TTF unmodified (no glyph changes, no renaming) and are bundled
with documents, which OFL allows; PDF embedding subsets them, which OFL allows.

Dependency notes found during the build: PptxGenJS pulls in an empty `https` stub package and `image-size` (npm audit:
high, denial of service on crafted images). Neither is in the browser bundle; the exports pass pictures as data URLs
that the page has already re-encoded as JPEG.

## 3. Privacy

Slide layouts are cached in the browser's IndexedDB (`localkit-slides`, up to 300 entries, layouts only, never
uploaded). The privacy page §3 needs one line saying so before the flag is turned on.
