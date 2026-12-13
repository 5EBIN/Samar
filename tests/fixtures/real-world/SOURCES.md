# Real-world test fixtures: sources and licences

Used by `tests/e2e/real-world/*.spec.ts`. Made or checked by `scripts/real-world-fixtures.mjs`
(`--check` verifies the web files against the sha256 values below; `--fetch` downloads them again from the URLs below;
`--make` rebuilds `made/`; `--large` builds `large/`).

Rules followed (Sebin, 2026-12-13): openly licensed files only, CC0 preferred; no photos of identifiable people; no
copyrighted documents. Wikimedia Commons (commons.wikimedia.org, upload.wikimedia.org) is not reachable from this
environment (the proxy answers 403), so the web files come from GitHub-hosted copies whose licence is stated at the source.
No HEIC file could be fetched or made here (see SKIPPED-CHECKS.md).

## web/ (fetched once from the web)

| File | Source URL | Licence | Author / source | sha256 |
|---|---|---|---|---|
| coffee.png | https://raw.githubusercontent.com/scikit-image/scikit-image/v0.19.3/skimage/data/coffee.png | CC0-1.0 | Rachel Michetti (via scikit-image) | cc02f8ca188b167c775a7101b5d767d1e71792cf762c33d6fa15a4599b5a8de7 |
| chelsea.png | https://raw.githubusercontent.com/scikit-image/scikit-image/v0.19.3/skimage/data/chelsea.png | CC0-1.0 | Stefan van der Walt (via scikit-image) | 596aa1e7cb875eb79f437e310381d26b338a81c2da23439704a73c4651e8c4bb |
| hubble_deep_field.jpg | https://raw.githubusercontent.com/scikit-image/scikit-image/v0.19.3/skimage/data/hubble_deep_field.jpg | Public domain (NASA) | NASA (via scikit-image) | 3a19c5dd8a927a9334bb1229a6d63711b1c0c767fb27e2286e7c84a3e2c2f5f4 |
| rocket.jpg | https://raw.githubusercontent.com/scikit-image/scikit-image/v0.19.3/skimage/data/rocket.jpg | Public domain (SpaceX) | SpaceX (via scikit-image) | c2dd0de7c538df8d111e479619b129464d0269d0ae5fd18ca91d33a7fdfea95c |
| text.png | https://raw.githubusercontent.com/scikit-image/scikit-image/v0.19.3/skimage/data/text.png | Public domain | Wikipedia File:Corner.png (via scikit-image) | bd84aa3a6e3c9887850d45d606c96b2e59433fbef50338570b63c319e668e6d1 |
| golden.epw | https://raw.githubusercontent.com/NREL/EnergyPlus/develop/weather/USA_CO_Golden-NREL.724666_TMY3.epw | EnergyPlus licence (BSD-3-Clause style); NREL TMY3 data | NREL / EnergyPlus | 65041e11615dac66cfac8b2e3f83ea0297f42f20fc90ef3723a8241153a62e0b |
| ara-langdata.txt | https://raw.githubusercontent.com/tesseract-ocr/langdata/main/ara/ara.training_text | Apache-2.0 | Google / tesseract-ocr langdata | ceb0f8b3f6622436fe32c8b9a832b3bf35fbc006eac00e515d32335d7a95d92a |
| hin-langdata.txt | https://raw.githubusercontent.com/tesseract-ocr/langdata/main/hin/hin.training_text | Apache-2.0 | Google / tesseract-ocr langdata | 5d234e527461901b4781767413ab165d158f71acde85fc4da21e8024ce7c0be0 |
| airport-codes-20k.csv | https://raw.githubusercontent.com/datasets/airport-codes/main/data/airport-codes.csv (header + first 20,000 rows; whole file sha256 9c75eb3cc8d15412880aaef7ac73e66f7e5a9957b985a9aaa6bc507dcb27fcd2) | ODC-PDDL-1.0 | OurAirports (via datasets/airport-codes) | e9585dcee5adda401a579c2e94805e698eddfe405c7d571bb6716eb307abd909 |
| type-counts.csv | https://raw.githubusercontent.com/datasets/airport-codes/main/data/type-counts.csv | ODC-PDDL-1.0 | OurAirports (via datasets/airport-codes) | ce170aa692e52574f884072866074185a6bc4bb10505e15e7e91398d5735217a |
| co2-mm-mlo.csv | https://raw.githubusercontent.com/datasets/co2-ppm/main/data/co2-mm-mlo.csv | US public domain (NOAA) | NOAA GML (via datasets/co2-ppm) | b70f81f663e593734d098dd6b50b03b5e1797262dd0758f409c35629d4a9b68d |

The scikit-image hashes match that project's own registry (`skimage/data/_registry.py` at v0.19.3); licences are as
stated in `skimage/data/__init__.py` there. Rejected: scikit-image `logo.png` and `page.png` (no licence stated),
datasets/gdp (CC-BY-4.0, needs attribution in the product) and datasets/country-codes (mixed licences).

## made/ (made here by `scripts/real-world-fixtures.mjs --make`, dedicated to the public domain under CC0-1.0)

All names, emails, phone numbers, card numbers and keys in these files are invented test data
(`example.com` addresses, the 4111 test card number, a fake `sk-test-` key).

| File | What it is | Made from | sha256 |
|---|---|---|---|
| handbook-12-pages.pdf | 12-page text PDF (travel policy, a "Confidential: Project Falcon" line on page 3) | pdf-lib, Helvetica | c9a4727b31b337a3500a90b162c84484718bff82ccabe70a5b56728127a50afc |
| expense-claim-form.pdf | 2-page AcroForm: text fields, a checkbox | pdf-lib | 03d0fcb6c9cb2bbb3248ff91e488b7b4f59c92d14eef52e6ca04db2c7dea6b04 |
| scanned-en.pdf | English invoice rendered, then greyscaled, tilted ±1.5°, noised, saved as JPEG in a PDF | Chromium + FreeSerif (GPL font with font exception; only rendered pixels are kept) + sharp | 3c5643a1a2954bbb5edec4b1a6b545777763694d2e12ade06d712da37e806b87 |
| scanned-ar.pdf | Arabic invoice, same process | as above | 260da89048910b52b99ab88d56496295c2e39f2534e2a7df7e1a3a7faebbdde3 |
| screenshot-settings.png | Settings-page screenshot with an email and a fake API key | Chromium | 6732e4337db0b7a96fbae86ab3eacc1faedfb01060cdb9dc5240dfe4af761e64 |
| coffee-with-gps.jpg | coffee.png as JPEG with EXIF (camera make/model, date, GPS 25°4′48″N 55°8′24″E) | web/coffee.png | 73a65b96162f4db649b3032315826c25d911ebc5749fe6b6ca4c31736132bbae |
| chelsea-with-gps.jpg | same, from chelsea.png | web/chelsea.png | 76be741d9345a002ee29911c07d9583eb9053a29faeee09ed1de9309f5d2f68e |
| rocket-with-gps.jpg | same, from rocket.jpg | web/rocket.jpg | 2fb5fc9be7f15b5efe8e7bfcee1be6e01a77739b7d9a41594e45cfa413a0c7a9 |
| airports-ae-in-om.xlsx | 2 sheets: UAE, India and Oman airports (8 columns), type counts | web/airport-codes-20k.csv, web/type-counts.csv (ODC-PDDL) | 20161fa5afb7ad578750e27c029eb52950bc9edf7b7bf6d32d228b423c8d978e |
| airport-types.csv | Second table for the join: type code, label, world count | web/type-counts.csv (ODC-PDDL) | a384a8e68573a01b3069a0e4ee1ca32c80302af2a437734d145ef7994a501f54 |
| survey-2026-03.csv | 240 survey rows: 0–10, 1–5 and 1–7 scores, region, English/Arabic/Hindi comments (seeded) | generated | 8c9300058b8b2261ca1109279dff24cef3852cb5e8941a12456e47bca03f8f10 |
| resume-alex-morgan.docx | One-page resume template (hand-written OOXML) | generated | 0063cae14274bc5e787e4a9b5749bd355719ff0d6e0b8983f7b39fd95e09a789 |
| resume-alex-morgan.pdf | The same resume as a text PDF | pdf-lib | 224a0adcc91326e8c2c42f4883521f57dd353beb20b4544487c9fc6e991714b4 |
| job-description.txt | Job description for the ATS checker | generated | 66fadc0af6bfb3af40121dbfe3840f75ed835e925fee7be8c3f9e5b70a1dcb38 |

## large/ (made on demand by the tests, git-ignored, same bytes every run)

| File | Size | Made from | sha256 |
|---|---|---|---|
| photo-large.png | 16.9 MB, 3000×2000 | web/coffee.png upscaled with seeded grain | f490a2677f0bcd71cb28371a7dc5da04ad9b58607102167d3836647542370ed9 |
| scan-pile-large.pdf | 61.3 MB, 15 pages | seeded noisy A4 "scans" as JPEG | 3fdfcc7925da864a5a0c6ff514d23b4dbfc69f642a70f9b5332e903fc5a5b979 |
| airports-48mb.csv | 48 MB (under the 50 MB table limit) | web/airport-codes-20k.csv repeated, with a copy number in `ident` | 71e80097452a321576518ef0a673dc198749f8052d01a5be91fc7cc7c528689a |
| words-19mb.txt | 19 MB (under the 20 MB word-counter limit) | web/hin-langdata.txt + the handbook text, repeated | e0b582119285041cdac0dc313eb430ced93d007b0fe618d108d5b9113c6318a4 |
