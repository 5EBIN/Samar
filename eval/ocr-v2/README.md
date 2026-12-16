# OCR regression set v2 (2026-12-16)

Synthetic set for the OCR column-layout regression fix (Sebin, 2026-12-16). Committed before any fix; not changed after
its first run. Made by `scripts/ocr-eval/v2-render.mjs` (all text written for this project, no real ID documents, no
photos of people; ID numbers are made up and pass the Verhoeff check).

- `manifest.json`: 29 images (single column, two columns, label:value forms, receipts, phone photos, and a four-face ID
  sheet at 320, 800 and 1600 px wide), with the languages a user would choose.
- `<page>.blocks.json`: ground truth, blocks in reading order with kind (text, qr, photo) and script.
- `images.sha256`: the rendered images. The images themselves (3.2 MB) are kept outside the repo; re-render with the
  script and compare against this list (fonts and Chromium can change pixels, in which case the run uses the kept copy).

Run: `OCR_V2_DIR=<images> OCR_V2_TAG=<tag> npx vitest run -c scripts/ocr-eval/vitest.config.ts v2`, then
`OCR_V2_DIR=<images> node scripts/ocr-eval/v2-score.mjs <tag> ...`.
