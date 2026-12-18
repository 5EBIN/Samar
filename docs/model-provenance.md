# Model provenance (round 12 part 7, for the Part 8 audit)

Every model, model head and lexicon that Localkit serves, where the exact bytes came from, and under what licence.
Hashes are pinned in `models.lock.json`; `node models/fetch-models.mjs` checks every served file against them offline,
and each engine refuses a file whose sha256 does not match when it loads. `tests/unit/model-provenance.test.ts` fails
if a model file is served that this list and the lock file do not cover.

No model loads with a page. Each is fetched from our own origin (`/models/v1/…`) the first time its tool is used.

## Served model files

| Model | Used by | Files (bytes) | Where these bytes came from | Upstream | Licence |
|---|---|---|---|---|---|
| blink-8M (static embeddings, 30,000 × 256) | File search, ATS meaning match, feedback analyser meaning check, Website maker and landing generator brief matching, icons and text routing | model.safetensors (30,720,088), tokenizer.json (718,504), config.json (200), modules.json (291) | Sebin's uploads (M0), checked against his `models.lock.json` | minishlab/blink-8M at `ba77620554…2783` | MIT (model card; the repository has no licence file, so `models/blink-8M.LICENSE` is the MIT text with the card's authors) |
| blink-8M-lite (blink-8M pruned to 16,755 tokens, int8 with one scale per row) | Website maker: reading the user's pasted text (file search keeps blink-8M) | model.safetensors (4,356,572), tokenizer.json (238,609), config.json (200), modules.json (291) | Made here from blink-8M by `scripts/sitegen/blink-lite.train.ts`; agreement with blink-8M checked by `tests/unit/textheads/blink-lite.test.ts` | minishlab/blink-8M at `ba77620554…2783` | MIT (as blink-8M; `models/blink-8M.LICENSE`) |
| Tesseract 4.0.0_best_int eng, ara, hin | OCR | eng (5,199,098), ara (2,495,395), hin (1,651,097) | Sebin's uploads (2026-12-11); the same bytes as npm `@tesseract.js-data/{eng,ara,hin}@1.0.0` after gunzip | tesseract-ocr tessdata (best, integer-quantised) | Apache-2.0 |
| U²-Net u2netp (ONNX) | Background remover | u2netp.onnx (4,574,861) | Sebin's upload (2026-12-15); the same file rembg publishes as `u2netp.onnx` in its v0.0.0 release | Weights: xuebinqin/U-2-Net at `ac7e1c817e…ff29`. Conversion: danielgatis/rembg at `525eb5431c…7e47` (no rembg code used) | Apache-2.0 (weights) and MIT (conversion); `models/u2netp.NOTICE.md` |
| MediaPipe Selfie Segmentation (selfie, ONNX) | Background remover, Person mode | selfie_segmenter.onnx (440,321) | Converted here (2026-12-16) by `scripts/models/selfie-tflite-to-onnx.py` from Google's `selfie_segmenter.tflite` (249,537 bytes, sha256 `191ac952…658b`, MediaPipe model storage); masks checked against MediaPipe's own runtime | Google MediaPipe, general 256 × 256 model (build `selfiesegmentation_mlkit-256x256-2021_01_19`); model card dated 2021-05-06 | Apache-2.0 (model card; licence text from google-ai-edge/mediapipe v0.10.35); `models/selfie.NOTICE.md` |
| PaddleOCR PP-OCRv5 mobile (ppocr, ONNX) | OCR: ID cards and pages with a code or photo (router, Sebin 2026-12-17), downloaded in the background while the OCR tool is used | det.onnx (4,748,769), rec-latin.onnx (7,855,803), rec-deva.onnx (7,936,806), dict-latin.txt (1,417), dict-deva.txt (1,944) | ONNX exports from PT-Perkasa-Pilar-Utama/ppu-paddle-ocr-models at `60c7c79a40…1f57` (Apache-2.0; its README says they came from paddleocr.ai). The official host was not reachable from the build machine: compare with it before relying on this | PaddlePaddle/PaddleOCR at `5cf9233040…980e` | Apache-2.0 (LICENSE read at that commit) |

Listed in the lock file but **not shipped** (Phase 4, off, no files served): ISNet (Apache-2.0), Whisper base (MIT).

## Written or trained here

| Item | Used by | Made from | Licence |
|---|---|---|---|
| `engines/sitegen/heads.json` (two small logistic heads over blink-8M plus hashed n-grams and flags: section type, page; card in `docs/sitemaker-heads-card.md`) | Website maker text routing (reads text only; never scores layouts) | `scripts/sitegen/heads_train.py` (rows from `scripts/sitegen/rows.train.ts`) on the anchor sentences in `engines/sitegen/route.ts` and the dev sets, written for this project, plus 957 lines in `scripts/sitegen/taught-rows.json` (Sebin's Qwen3-4B teacher lines, Apache-2.0, labelled offline by his Student A, BERT-mini, Apache-2.0; Student A is not shipped) | Same as the project |
| `tools/survtext/head.json` (softmax head over blink-8M: Positive / Negative / Unsure) | Feedback analyser meaning check | `scripts/survtext/head.train.ts` on the 100 hand-labelled reviews in `tests/correctness/fixtures/reviews.ts` and the anchors in `tools/survtext/anchors.ts`, all written for this project | Same as the project |
| VADER lexicon and rules (`engines/vader/`) | Feedback analyser, survey comments | The MIT port of VADER (Hutto and Gilbert, 2014), golden-tested against the Python original | MIT (`engines/vader/LICENSE`) |

Runtimes and codecs (ONNX Runtime Web, Tesseract core, jSquash encoders, React and Vue runtimes for exports) are code,
not models: they are covered by the npm licence scan and NOTICE.

## Not checked yet

- **Training data of the upstream models.** blink-8M's card lists three Hugging Face datasets
  (minishlab/tokenlearn-c4-en-bge-base-en-v1.5, lightonai/embeddings-pre-training-curated,
  lightonai/embeddings-fine-tuning-filtered-en). Their own licences and sources were not read: Hugging Face is not
  reachable from this build environment. U²-Net's paper names DUTS-TR as its training set; the Selfie Segmentation card does not name its training data (a
  MediaPipe issue asking about it, #6404, was closed on 2026-12-03 without an answer on the data); Tesseract's training data was not looked at. Neither was
  checked beyond the model licence.

## ScanCode (round 13, answer 5, 2026-12-16)

ScanCode Toolkit 33.0.0 ran once in a throwaway Python virtual environment outside the repository (`/tmp/venv-scan`); it
is not a dependency and nothing of it is committed. Size: 127 MB downloaded (82 wheels; the scancode-toolkit wheel itself
is 3.76 MB), 562 MB installed. Its package scan (`-p`) crashes on Python 3.13, so it ran as `scancode -cl --info`
(licences, copyrights, file info), 3 processes, 120 s per file.

- **Repository** (`git archive` of the commonmark branch, 730 files, 59 MB, 5.4 min): no AGPL, GPL or non-commercial
  code. Every GPL hit is our own comment saying a GPL library is *not* used (Trianglify in `engines/sitegen/art.ts`,
  libimagequant in `lib/quantise.ts`, its test, and `tools/imgcompress/tool.ts`), or a licence name in docs
  (HANDOFF.md, DECISIONS.md, slide-maker.md) and the notices under `licenses/third-party/`. CC-BY-SA-4.0 is found only in
  the two CommonMark test files (the spec is a pinned devDependency, never in the build). `package-lock.json` lists
  sharp's libvips as LGPL-3.0-or-later: sharp is used by scripts and tests in Node only, never in the site. One file
  (`models/golden/blink-8M.golden.json`, numbers) timed out in the copyright scan.
- **Built site** (`out/`, 1,441 text files; wasm, models, fonts and images skipped, 3.9 min): every GPL, LGPL, MPL,
  "proprietary" and "unknown" hit is inside the Licences page and its data chunks (the notices we ship, such as Mbed TLS
  "Apache-2.0 chosen from Apache-2.0 OR GPL-2.0-or-later", OpenLibm's note on its LGPL test files, Eigen MPL-2.0) or the
  Terms page. Copyright holders found are the ones in NOTICE (Adobe for the PDF.js CMaps, IBM, Google, Meta, Microsoft,
  the libjpeg, libpng and zlib authors, the font projects).

