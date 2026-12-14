# OCR benchmark

tesseract.js 7.0.0, Tesseract core 5.1.0-288-g2a9c1, traineddata 4.0.0_best_int. Read through the site's OCR page in Chromium (Playwright). 50 pages x 2 (scan, photo); synthetic, see docs/ocr-eval/README.md.
CER and WER are edit distance over reference length (NFC, whitespace joined), weighted by length. "Words missed" ignores order: reference words found nowhere in the output. Speed excludes each language's first read, which includes the download.

## CPU unthrottled

### By language

| | pages | CER % | WER % | words missed % (any order) | mean conf | median s | p90 s |
|---|---|---|---|---|---|---|---|
| ara | 20 | 40.7 | 55.5 | 26.3 | 78 | 1.5 | 5.5 |
| eng | 60 | 30.1 | 39.4 | 8.2 | 90 | 2.2 | 3.1 |
| hin | 20 | 34.1 | 56.5 | 25.1 | 83 | 1.4 | 5.1 |

### By language and capture

| | pages | CER % | WER % | words missed % (any order) | mean conf | median s | p90 s |
|---|---|---|---|---|---|---|---|
| ara photo | 10 | 51 | 70.4 | 37.8 | 71 | 1.5 | 5.5 |
| ara scan | 10 | 30.5 | 40.7 | 14.7 | 85 | 1.5 | 2.5 |
| eng photo | 30 | 33.2 | 45.6 | 12.4 | 86 | 1.9 | 2.8 |
| eng scan | 30 | 27.1 | 33.1 | 4 | 94 | 2.3 | 3.3 |
| hin photo | 10 | 38.9 | 64.3 | 33.8 | 75 | 1.3 | 5.1 |
| hin scan | 10 | 29.3 | 48.7 | 16.5 | 91 | 1.4 | 2 |

### By page type

| | pages | CER % | WER % | words missed % (any order) | mean conf | median s | p90 s |
|---|---|---|---|---|---|---|---|
| clean print | 14 | 0.5 | 3.8 | 2.3 | 92 | 2 | 2.8 |
| multi-column | 14 | 67 | 86.2 | 7.2 | 89 | 2.8 | 3.6 |
| photo (blur, tilt, light) | 50 | 36.6 | 51.7 | 19 | 81 | 1.7 | 3 |
| small fonts | 11 | 0.4 | 3.1 | 1.6 | 93 | 2.3 | 2.6 |
| tables | 11 | 39.4 | 40 | 39.3 | 92 | 0.9 | 1.1 |

Speed: median 1.8 s, p90 3.1 s per page; first read (with download) eng 2.7 s, ara 1.7 s, hin 1.9 s.

Memory: peak resident memory of the whole browser 96 MB (idle tab 84 MB). First-run download: eng 6.7 MB, ara 4 MB, hin 3.2 MB (each language measured in a fresh browser profile, so each figure includes the engine).

## CPU 4x throttled (subset)

Throttle: cgroup: whole browser limited to 1/4 of one core.

### By language

| | pages | CER % | WER % | words missed % (any order) | mean conf | median s | p90 s |
|---|---|---|---|---|---|---|---|
| ara | 5 | 2.2 | 8.3 | 6.5 | 85 | 13.5 | 15.3 |
| eng | 8 | 35.1 | 45.6 | 9.1 | 90 | 18.8 | 32.3 |
| hin | 5 | 4.6 | 24.3 | 15.2 | 87 | 8.6 | 13 |

### By language and capture

| | pages | CER % | WER % | words missed % (any order) | mean conf | median s | p90 s |
|---|---|---|---|---|---|---|---|
| ara photo | 2 | 3.7 | 13.1 | 8.3 | 84 | 11.9 | 15.3 |
| ara scan | 3 | 1.3 | 5.5 | 5.5 | 86 | 13.5 | 14 |
| eng photo | 4 | 39.3 | 52.8 | 14.6 | 87 | 14.3 | 27.6 |
| eng scan | 4 | 30.9 | 38.4 | 3.5 | 94 | 23.3 | 32.3 |
| hin photo | 2 | 8.1 | 29.3 | 21.3 | 80 | 7.4 | 13 |
| hin scan | 3 | 2.1 | 20.8 | 10.9 | 92 | 8.6 | 8.8 |

### By page type

| | pages | CER % | WER % | words missed % (any order) | mean conf | median s | p90 s |
|---|---|---|---|---|---|---|---|
| clean print | 7 | 1.3 | 10.7 | 6.6 | 90 | 8.8 | 14 |
| multi-column | 1 | 69.9 | 88.7 | 0.3 | 94 | 32.3 | 32.3 |
| photo (blur, tilt, light) | 8 | 28.7 | 43 | 14.9 | 84 | 13 | 27.6 |
| small fonts | 1 | 0 | 0 | 0 | 95 | 23.3 | 23.3 |
| tables | 1 | 35.4 | 36.2 | 36.2 | 91 | 10.4 | 10.4 |

Speed: median 13.5 s, p90 27.6 s per page; first read (with download) eng 30.8 s, ara 20.2 s, hin 18.9 s.

Memory: peak resident memory of the whole browser 102 MB (idle tab 89 MB). First-run download: eng 6.7 MB, ara 4 MB, hin 3.2 MB (each language measured in a fresh browser profile, so each figure includes the engine).

