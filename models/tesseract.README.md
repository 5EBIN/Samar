# Tesseract language data (OCR)

- Files: `eng.traineddata`, `ara.traineddata`, `hin.traineddata`, from the Tesseract `4.0.0_best_int` set (LSTM, integer weights).
- Source: Sebin's uploads (2026-12-11). They are the same bytes as npm `@tesseract.js-data/{eng,ara,hin}@1.0.0` after gunzip;
  the `.gz` hashes from that package are kept in `models.lock.json` under `tesseract.gz` for reference.
- Licence: Apache-2.0 (Tesseract's trained data). The licence text is the one shipped with tesseract.js-core.
- Served from `/models/v1/tesseract/4.0.0_best_int/`, uncompressed. The OCR engine (`engines/tesseract`) fetches a language
  only when the OCR tool runs with it, checks its sha256 against `models.lock.json`, and refuses a file that does not match.
- Not in the offline precache (`scripts/build-sw.mjs` skips `models/**`).
