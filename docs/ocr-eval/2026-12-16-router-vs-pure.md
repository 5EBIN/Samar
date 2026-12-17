# OCR: router vs pure PaddleOCR (Sebin 12-16, 13:12)

Decided by eval, not by guess. Configurations: (a) 03da6db pre-column, (b) 2070960 (feat/ocr-fix with QR finder
patterns, bands and the page-edge fix), (c) ROUTER ("cfin"), (d) pure PaddleOCR. All four read the same 53 pages:
29 v2 pages, the 225 px card, the 552 px masked card, 2 phone-photo cards and the 20-page synthetic scanned PDF
(v2-render.mjs and v3.eval.ts, committed in 65ff413 before their first run).

Measured on a 4-core cloud container, WASM only, in Node, with other work running. WebGPU could not be measured (no
GPU). "Peak MB" is the RSS of the whole eval process, which grows over the run; it is not per page.

## Gates

- (c) CER ≤ (a) on every page: **pass** (53/53). CER ≤ (b) on column/form pages: **pass**.
- (c) classic pages near (a)'s speed: card-1-225 1.2 s (target ~1.7 s) **pass**; single/receipt/photo pages about
  (a)'s speed; **fails** on ID sheets (7–9.7 s vs 2.4 s: up to three reads) and on PDF classic pages (~1.5 s vs ~0.6 s:
  the page plan costs 0.5–1 s, and (a) had none).
- Zero "[unreadable]" in all four; no 180°-turned output in (b), (c), (d) ((a) turned 2 pages).
- Note: on the 1600 px ID sheets the router routes "card" → classic and keeps (a)'s table jumble (~71%), where (b)
  and (d) read them at ~0.5%. Overall on ID cards (c) is worse than (b) (27.0% vs 12.0%).

## Changes from the 13:12 design, and why (all decided by this eval)

- Column path keeps the ink mask ON (no evening out): grey crops lost a nukta on form-3 (0.6% vs 0.3%).
- Specks smaller than half a letter are folded into the nearest line (colon dots, anusvara read alone as junk; form-4).
- PaddleOCR's read must beat the others' score by 5 to be kept: its CTC confidence runs higher than Tesseract's.
- A 90°-turned retry is kept only with ≥ 80% of the upright read's words (idsheet-2/3-320 had kept a turned read).
- The scorer strips the ID check notes before CER; notes are scored on their own ("ID right (notes right)").
- PaddleOCR code lives in scripts/ocr-eval/ppocr, not engines/: nothing on the site loads it until Sebin approves.
- Row rule (item 3) in every configuration that orders lines.

## Results by page type and per page

| Type | a: CER raw · order acc · QR+photo right · ID right (notes right) · s/page · peak MB | b: CER raw · order acc · QR+photo right · ID right (notes right) · s/page · peak MB | cfin: CER raw · order acc · QR+photo right · ID right (notes right) · s/page · peak MB · PaddleOCR used | d: CER raw · order acc · QR+photo right · ID right (notes right) · s/page · peak MB |
|---|---|---|---|---|
| single | 0.0% · 100.0% · 4/4 · – · 1.77 · 393 | 0.0% · 100.0% · 4/4 · – · 1.23 · 333 | 0.0% · 100.0% · 4/4 · – · 1.70 · 410 · 0/4 | 0.0% · 100.0% · 4/4 · – · 2.69 · 611 |
| twocol | 38.4% · 80.0% · 4/4 · – · 2.19 · 424 | 0.0% · 100.0% · 4/4 · – · 1.57 · 363 | 0.0% · 100.0% · 4/4 · – · 1.08 · 525 · 0/4 | 0.0% · 100.0% · 4/4 · – · 3.49 · 707 |
| form | 21.4% · 93.5% · 4/4 · – · 1.39 · 424 | 0.1% · 100.0% · 4/4 · – · 1.03 · 424 | 0.1% · 100.0% · 4/4 · – · 1.03 · 522 · 0/4 | 0.4% · 100.0% · 4/4 · – · 2.34 · 707 |
| receipt | 0.4% · 100.0% · 4/4 · – · 0.86 · 459 | 0.4% · 100.0% · 4/4 · – · 0.66 · 426 | 0.4% · 100.0% · 4/4 · – · 0.87 · 534 · 0/4 | 0.5% · 100.0% · 4/4 · – · 1.55 · 705 |
| photo | 15.3% · 93.8% · 4/4 · – · 1.57 · 471 | 0.1% · 100.0% · 4/4 · – · 1.18 · 446 | 0.1% · 100.0% · 4/4 · – · 1.39 · 524 · 0/4 | 0.3% · 100.0% · 4/4 · – · 2.35 · 774 |
| idcard | 39.4% · 93.4% · 0/13 · 32/38 (32) · 1.86 · 604 | 12.0% · 94.4% · 11/13 · 36/38 (27) · 1.79 · 650 | 27.0% · 93.0% · 11/13 · 32/38 (26) · 5.12 · 1202 · 8/13 | 6.8% · 93.9% · 11/13 · 36/38 (27) · 3.40 · 846 |
| small | 66.8% · 89.5% · 0/4 · 11/13 (11) · 1.94 · 604 | 31.5% · 88.0% · 4/4 · 13/13 (10) · 1.89 · 647 | 32.7% · 89.2% · 4/4 · 11/13 (9) · 7.00 · 1202 · 4/4 | 16.3% · 89.1% · 4/4 · 13/13 (10) · 3.27 · 846 |
| pdf | 22.2% · 88.9% · 20/20 · – · 0.84 · 687 | 22.2% · 88.9% · 20/20 · – · 0.84 · 591 | 2.4% · 98.8% · 20/20 · – · 1.50 · 1253 · 0/20 | 3.1% · 98.8% · 20/20 · – · 3.42 · 922 |
| all | 24.7% · 91.6% · 40/53 · 32/38 (32) · 1.36 · 687 | 12.3% · 94.6% · 51/53 · 36/38 (27) · 1.19 · 650 | 6.6% · 97.5% · 51/53 · 32/38 (26) · 2.28 · 1253 · 8/53 | 2.8% · 97.5% · 51/53 · 36/38 (27) · 3.06 · 922 |

| | a | b | cfin | d |
|---|---|---|---|---|
| 20-page PDF, total s | 16.9 | 16.9 | 29.9 | 68.4 |
| "[unreadable]" in any output | 0 | 0 | 0 | 0 |
| pages turned (all are upright) | 2 | 0 | 0 | 0 |

Per page:

| Page | a: CER raw · order · QR/photo · ID (note) · s · MB | b: CER raw · order · QR/photo · ID (note) · s · MB | cfin: CER raw · order · QR/photo · ID (note) · s · MB · route→kept | d: CER raw · order · QR/photo · ID (note) · s · MB |
|---|---|---|---|---|
| single-1 | 0.0% · 6/6 · 0/0 0/0 · – · 2.1 · 297 | 0.0% · 6/6 · 0/0 0/0 · – · 1.6 · 280 | 0.0% · 6/6 · 0/0 0/0 · – · 2.2 · 331 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 3.5 · 572 |
| single-2 | 0.0% · 6/6 · 0/0 0/0 · – · 2.0 · 341 | 0.0% · 6/6 · 0/0 0/0 · – · 1.2 · 332 | 0.0% · 6/6 · 0/0 0/0 · – · 1.6 · 388 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 2.3 · 585 |
| single-3 | 0.0% · 6/6 · 0/0 0/0 · – · 1.5 · 367 | 0.0% · 6/6 · 0/0 0/0 · – · 1.1 · 333 | 0.0% · 6/6 · 0/0 0/0 · – · 1.5 · 398 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 2.7 · 605 |
| single-4 | 0.0% · 6/6 · 0/0 0/0 · – · 1.5 · 393 | 0.0% · 6/6 · 0/0 0/0 · – · 1.0 · 325 | 0.0% · 6/6 · 0/0 0/0 · – · 1.5 · 410 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 2.3 · 611 |
| twocol-1 | 37.8% · 8/10 · 0/0 0/0 · – · 2.2 · 364 | 0.0% · 10/10 · 0/0 0/0 · – · 1.5 · 343 | 0.0% · 10/10 · 0/0 0/0 · – · 1.1 · 520 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 3.4 · 698 |
| twocol-2 | 39.8% · 8/10 · 0/0 0/0 · – · 2.1 · 399 | 0.0% · 10/10 · 0/0 0/0 · – · 1.6 · 347 | 0.0% · 10/10 · 0/0 0/0 · – · 1.0 · 521 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 3.2 · 698 |
| twocol-3 | 38.7% · 8/10 · 0/0 0/0 · – · 2.2 · 399 | 0.0% · 10/10 · 0/0 0/0 · – · 1.6 · 360 | 0.0% · 10/10 · 0/0 0/0 · – · 1.1 · 524 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 3.5 · 703 |
| twocol-4 | 37.4% · 8/10 · 0/0 0/0 · – · 2.2 · 424 | 0.0% · 10/10 · 0/0 0/0 · – · 1.6 · 363 | 0.0% · 10/10 · 0/0 0/0 · – · 1.1 · 525 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 3.9 · 707 |
| form-1 | 8.2% · 8/10 · 0/0 0/0 · – · 1.4 · 424 | 0.0% · 10/10 · 0/0 0/0 · – · 0.9 · 363 | 0.0% · 10/10 · 0/0 0/0 · – · 0.8 · 522 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 2.0 · 707 |
| form-2 | 0.0% · 10/10 · 0/0 0/0 · – · 1.0 · 391 | 0.0% · 10/10 · 0/0 0/0 · – · 0.8 · 341 | 0.0% · 10/10 · 0/0 0/0 · – · 0.8 · 504 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 1.6 · 695 |
| form-3 | 20.3% · 7/10 · 0/0 0/0 · – · 1.8 · 391 | 0.3% · 10/10 · 0/0 0/0 · – · 1.4 · 421 | 0.3% · 10/10 · 0/0 0/0 · – · 1.5 · 522 · column→column | 1.2% · 10/10 · 0/0 0/0 · – · 2.9 · 704 |
| form-4 | 47.7% · 4/10 · 0/0 0/0 · – · 1.4 · 419 | 0.0% · 10/10 · 0/0 0/0 · – · 1.1 · 424 | 0.0% · 10/10 · 0/0 0/0 · – · 1.1 · 507 · column→column | 0.3% · 10/10 · 0/0 0/0 · – · 2.8 · 704 |
| receipt-1 | 0.4% · 10/10 · 0/0 0/0 · – · 1.0 · 418 | 0.4% · 10/10 · 0/0 0/0 · – · 0.7 · 425 | 0.4% · 10/10 · 0/0 0/0 · – · 0.9 · 534 · classic→classic | 0.0% · 10/10 · 0/0 0/0 · – · 1.7 · 705 |
| receipt-2 | 0.4% · 10/10 · 0/0 0/0 · – · 0.8 · 432 | 0.4% · 10/10 · 0/0 0/0 · – · 0.7 · 425 | 0.4% · 10/10 · 0/0 0/0 · – · 0.9 · 508 · classic→classic | 0.4% · 10/10 · 0/0 0/0 · – · 1.4 · 705 |
| receipt-3 | 0.4% · 10/10 · 0/0 0/0 · – · 0.8 · 458 | 0.4% · 10/10 · 0/0 0/0 · – · 0.7 · 425 | 0.4% · 10/10 · 0/0 0/0 · – · 0.9 · 484 · classic→classic | 0.8% · 10/10 · 0/0 0/0 · – · 1.6 · 705 |
| receipt-4 | 0.4% · 10/10 · 0/0 0/0 · – · 0.8 · 459 | 0.4% · 10/10 · 0/0 0/0 · – · 0.6 · 426 | 0.4% · 10/10 · 0/0 0/0 · – · 0.8 · 485 · classic→classic | 0.8% · 10/10 · 0/0 0/0 · – · 1.5 · 705 |
| photo-1 | 0.0% · 6/6 · 0/0 0/0 · – · 1.4 · 463 | 0.0% · 6/6 · 0/0 0/0 · – · 1.1 · 428 | 0.0% · 6/6 · 0/0 0/0 · – · 1.6 · 508 · classic→classic | 1.1% · 6/6 · 0/0 0/0 · – · 2.1 · 705 |
| photo-2 | 0.0% · 6/6 · 0/0 0/0 · – · 1.3 · 465 | 0.0% · 6/6 · 0/0 0/0 · – · 1.1 · 428 | 0.0% · 6/6 · 0/0 0/0 · – · 1.7 · 524 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 2.3 · 705 |
| photo-3 | 38.1% · 8/10 · 0/0 0/0 · – · 2.6 · 471 | 0.0% · 10/10 · 0/0 0/0 · – · 1.7 · 446 | 0.0% · 10/10 · 0/0 0/0 · – · 1.2 · 522 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 3.6 · 774 |
| photo-4 | 0.4% · 10/10 · 0/0 0/0 · – · 1.0 · 471 | 0.4% · 10/10 · 0/0 0/0 · – · 0.8 · 444 | 0.4% · 10/10 · 0/0 0/0 · – · 1.0 · 519 · classic→classic | 0.0% · 10/10 · 0/0 0/0 · – · 1.4 · 774 |
| idsheet-1-320 | 32.8% · 6/20 · 0/2 0/1 · 4/4 (4) · 2.5 · 469 | 29.3% · 7/20 · 2/2 1/1 · 4/4 (3) · 2.4 · 456 | 15.6% · 13/20 · 2/2 1/1 · 4/4 (3) · 7.8 · 932 · classic→paddle | 15.6% · 13/20 · 2/2 1/1 · 4/4 (3) · 4.4 · 755 |
| idsheet-1-800 | 1.3% · 19/20 · 0/2 0/1 · 4/4 (4) · 2.4 · 487 | 0.4% · 19/20 · 2/2 1/1 · 4/4 (3) · 1.7 · 491 | 1.1% · 19/20 · 2/2 1/1 · 4/4 (3) · 7.2 · 1016 · classic→classic | 1.3% · 19/20 · 2/2 1/1 · 4/4 (3) · 4.7 · 781 |
| idsheet-1-1600 | 1.3% · 19/20 · 0/2 0/1 · 4/4 (4) · 2.4 · 530 | 0.5% · 19/20 · 2/2 1/1 · 2/4 (1) · 2.2 · 574 | 1.1% · 19/20 · 2/2 1/1 · 4/4 (3) · 7.3 · 1138 · classic→classic | 0.5% · 19/20 · 2/2 1/1 · 2/4 (1) · 4.8 · 834 |
| idsheet-2-320 | 85.4% · 4/20 · 0/2 0/1 · 4/4 (4) · 2.5 · 541 | 33.3% · 6/20 · 2/2 1/1 · 4/4 (3) · 2.3 · 577 | 18.2% · 12/20 · 2/2 1/1 · 4/4 (3) · 9.7 · 1061 · classic→paddle | 18.2% · 12/20 · 2/2 1/1 · 4/4 (3) · 3.7 · 834 |
| idsheet-2-800 | 1.6% · 19/20 · 0/2 0/1 · 4/4 (4) · 2.5 · 563 | 0.5% · 19/20 · 2/2 1/1 · 4/4 (3) · 1.8 · 577 | 0.5% · 19/20 · 2/2 1/1 · 4/4 (3) · 7.2 · 1159 · classic→classic | 1.8% · 18/20 · 2/2 1/1 · 4/4 (3) · 4.4 · 807 |
| idsheet-2-1600 | 73.5% · 4/20 · 0/2 0/1 · 2/4 (2) · 2.5 · 589 | 0.4% · 19/20 · 2/2 1/1 · 4/4 (3) · 2.0 · 608 | 71.0% · 4/20 · 2/2 1/1 · 2/4 (2) · 3.4 · 1191 · classic→classic | 0.5% · 19/20 · 2/2 1/1 · 4/4 (3) · 4.6 · 838 |
| idsheet-3-320 | 85.8% · 3/20 · 0/2 0/1 · 2/4 (2) · 2.3 · 590 | 35.1% · 5/20 · 2/2 1/1 · 4/4 (3) · 2.3 · 607 | 68.8% · 3/20 · 2/2 1/1 · 2/4 (2) · 9.4 · 1191 · classic→classic | 17.4% · 11/20 · 2/2 1/1 · 4/4 (3) · 4.2 · 838 |
| idsheet-3-800 | 1.6% · 19/20 · 0/2 0/1 · 4/4 (4) · 2.2 · 590 | 0.5% · 19/20 · 2/2 1/1 · 4/4 (3) · 1.7 · 537 | 0.7% · 19/20 · 2/2 1/1 · 4/4 (3) · 7.3 · 1158 · classic→classic | 1.4% · 19/20 · 2/2 1/1 · 4/4 (3) · 4.3 · 800 |
| idsheet-3-1600 | 71.7% · 4/20 · 0/2 0/1 · 2/4 (2) · 2.3 · 604 | 0.5% · 19/20 · 2/2 1/1 · 4/4 (3) · 2.1 · 594 | 71.7% · 4/20 · 2/2 1/1 · 2/4 (2) · 3.3 · 1202 · classic→classic | 0.7% · 19/20 · 2/2 1/1 · 4/4 (3) · 4.6 · 846 |
| card-1-225 | 39.5% · 4/5 · 0/1 0/1 · 1/1 (1) · 0.5 · 604 | 8.6% · 4/5 · 1/1 1/1 · 1/1 (1) · 0.6 · 647 | 0.0% · 5/5 · 1/1 1/1 · 1/1 (1) · 1.2 · 1202 · classic→paddle | 0.0% · 5/5 · 1/1 1/1 · 1/1 (1) · 0.8 · 846 |
| masked-1-552 | 48.8% · 4/8 · 0/1 0/1 · – · 0.7 · 602 | 4.9% · 7/8 · 1/1 1/1 · – · 0.6 · 647 | 7.3% · 7/8 · 1/1 1/1 · – · 1.2 · 1158 · classic→classic | 1.6% · 7/8 · 1/1 1/1 · – · 1.6 · 720 |
| phone-card-1 | 2.5% · 5/5 · 0/1 0/1 · 1/1 (1) · 0.7 · 602 | 18.5% · 4/5 · 1/1 0/1 · 1/1 (1) · 0.6 · 650 | 2.5% · 5/5 · 1/1 0/1 · 1/1 (1) · 0.8 · 1158 · classic→classic | 0.0% · 5/5 · 1/1 0/1 · 1/1 (1) · 1.0 · 721 |
| phone-masked-1 | 50.4% · 3/8 · 0/1 0/1 · – · 0.8 · 602 | 48.0% · 4/8 · 2/1 0/1 · – · 2.9 · 589 | 50.4% · 3/8 · 2/1 0/1 · – · 0.8 · 1160 · classic→classic | 38.2% · 3/8 · 2/1 0/1 · – · 1.1 · 721 |
| pdf-p01 | 0.0% · 6/6 · 0/0 0/0 · – · 2.2 · 687 | 0.0% · 6/6 · 0/0 0/0 · – · 2.0 · 591 | 0.0% · 6/6 · 0/0 0/0 · – · 2.4 · 1253 · classic→classic | 18.4% · 5/6 · 0/0 0/0 · – · 4.0 · 922 |
| pdf-p02 | 37.5% · 8/10 · 0/0 0/0 · – · 0.9 · 687 | 37.5% · 8/10 · 0/0 0/0 · – · 0.9 · 591 | 0.0% · 10/10 · 0/0 0/0 · – · 1.5 · 1253 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 5.2 · 922 |
| pdf-p03 | 0.0% · 6/6 · 0/0 0/0 · – · 0.7 · 687 | 0.0% · 6/6 · 0/0 0/0 · – · 0.7 · 591 | 0.0% · 6/6 · 0/0 0/0 · – · 1.5 · 1253 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 2.5 · 922 |
| pdf-p04 | 37.1% · 8/10 · 0/0 0/0 · – · 1.0 · 687 | 37.1% · 8/10 · 0/0 0/0 · – · 1.0 · 591 | 0.0% · 10/10 · 0/0 0/0 · – · 1.5 · 1253 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 3.8 · 922 |
| pdf-p05 | 0.0% · 6/6 · 0/0 0/0 · – · 0.6 · 687 | 0.0% · 6/6 · 0/0 0/0 · – · 0.6 · 591 | 0.0% · 6/6 · 0/0 0/0 · – · 1.5 · 1253 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 2.7 · 922 |
| pdf-p06 | 36.3% · 8/10 · 0/0 0/0 · – · 1.1 · 687 | 36.3% · 8/10 · 0/0 0/0 · – · 1.0 · 591 | 0.0% · 10/10 · 0/0 0/0 · – · 1.5 · 1253 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 4.2 · 922 |
| pdf-p07 | 0.0% · 9/9 · 0/0 0/0 · – · 0.4 · 687 | 0.0% · 9/9 · 0/0 0/0 · – · 0.4 · 591 | 0.0% · 9/9 · 0/0 0/0 · – · 0.8 · 1253 · column→column | 0.0% · 9/9 · 0/0 0/0 · – · 2.1 · 922 |
| pdf-p08 | 37.0% · 8/10 · 0/0 0/0 · – · 0.9 · 687 | 37.0% · 8/10 · 0/0 0/0 · – · 0.9 · 591 | 37.0% · 8/10 · 0/0 0/0 · – · 1.4 · 1253 · column→column | 37.0% · 8/10 · 0/0 0/0 · – · 4.2 · 922 |
| pdf-p09 | 0.0% · 6/6 · 0/0 0/0 · – · 0.5 · 687 | 0.0% · 6/6 · 0/0 0/0 · – · 0.6 · 591 | 0.0% · 6/6 · 0/0 0/0 · – · 1.5 · 1253 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 2.7 · 922 |
| pdf-p10 | 38.7% · 8/10 · 0/0 0/0 · – · 1.0 · 687 | 38.7% · 8/10 · 0/0 0/0 · – · 1.1 · 591 | 0.0% · 10/10 · 0/0 0/0 · – · 1.6 · 1253 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 4.5 · 922 |
| pdf-p11 | 0.0% · 6/6 · 0/0 0/0 · – · 0.7 · 687 | 0.0% · 6/6 · 0/0 0/0 · – · 0.7 · 591 | 0.0% · 6/6 · 0/0 0/0 · – · 1.8 · 1253 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 3.3 · 922 |
| pdf-p12 | 36.9% · 8/10 · 0/0 0/0 · – · 1.0 · 687 | 36.9% · 8/10 · 0/0 0/0 · – · 1.1 · 591 | 0.0% · 10/10 · 0/0 0/0 · – · 1.6 · 1253 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 4.3 · 922 |
| pdf-p13 | 0.0% · 6/6 · 0/0 0/0 · – · 0.7 · 687 | 0.0% · 6/6 · 0/0 0/0 · – · 0.7 · 591 | 0.0% · 6/6 · 0/0 0/0 · – · 1.6 · 1253 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 3.2 · 922 |
| pdf-p14 | 36.9% · 8/10 · 0/0 0/0 · – · 1.0 · 687 | 36.9% · 8/10 · 0/0 0/0 · – · 1.0 · 591 | 0.0% · 10/10 · 0/0 0/0 · – · 1.5 · 1253 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 4.0 · 922 |
| pdf-p15 | 0.0% · 6/6 · 0/0 0/0 · – · 0.5 · 687 | 0.0% · 6/6 · 0/0 0/0 · – · 0.6 · 591 | 0.0% · 6/6 · 0/0 0/0 · – · 1.5 · 1253 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 2.7 · 922 |
| pdf-p16 | 2.4% · 9/9 · 0/0 0/0 · – · 0.5 · 687 | 2.4% · 9/9 · 0/0 0/0 · – · 0.5 · 591 | 0.0% · 9/9 · 0/0 0/0 · – · 1.0 · 1253 · column→column | 0.0% · 9/9 · 0/0 0/0 · – · 2.1 · 922 |
| pdf-p17 | 0.0% · 6/6 · 0/0 0/0 · – · 0.6 · 687 | 0.0% · 6/6 · 0/0 0/0 · – · 0.6 · 591 | 0.0% · 6/6 · 0/0 0/0 · – · 1.2 · 1253 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 2.7 · 922 |
| pdf-p18 | 38.4% · 8/10 · 0/0 0/0 · – · 0.9 · 687 | 38.4% · 8/10 · 0/0 0/0 · – · 0.9 · 591 | 0.0% · 10/10 · 0/0 0/0 · – · 1.5 · 1253 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 4.0 · 922 |
| pdf-p19 | 0.0% · 6/6 · 0/0 0/0 · – · 0.7 · 687 | 0.0% · 6/6 · 0/0 0/0 · – · 0.7 · 591 | 0.0% · 6/6 · 0/0 0/0 · – · 1.7 · 1253 · classic→classic | 0.0% · 6/6 · 0/0 0/0 · – · 2.6 · 922 |
| pdf-p20 | 38.4% · 8/10 · 0/0 0/0 · – · 1.0 · 687 | 38.4% · 8/10 · 0/0 0/0 · – · 1.0 · 591 | 0.0% · 10/10 · 0/0 0/0 · – · 1.4 · 1253 · column→column | 0.0% · 10/10 · 0/0 0/0 · – · 3.6 · 922 |


Routes (c): single, receipts, photo-1/2/4, cards and ID sheets → classic; two-column, forms and photo-3 → column;
PDF odd pages column, even pages classic. PaddleOCR was needed on 8 of 53 pages (ID sheets and card-1-225).

Hard pages: pdf-p08 (two sections, each in two columns, the second heading only in the left column) reads at 37% in
every configuration. phone-masked-1: the page plan finds a second, false QR.

## PaddleOCR models (eval only; not in models.lock or on the site)

The official files are on paddle-model-ecology.bj.bcebos.com, which this environment's proxy refuses. The eval used
the ONNX conversions in PT-Perkasa-Pilar-Utama/ppu-paddle-ocr-models (Apache-2.0; its README says they came from
paddleocr.ai). Before shipping, re-fetch from the official host and compare.

| File | Bytes | sha256 |
|---|---|---|
| PP-OCRv5 mobile detector | 4,748,769 | d7fe3ea7…c7924 |
| PP-OCRv5 English recogniser | 7,855,803 | 1081b104…124bf |
| PP-OCRv5 Devanagari recogniser | 7,936,806 | 932e2d53…1f3ce |
| English dictionary | 1,417 | c60d46e9e01d500ed6388fe8681051eac9cf6692e0d57238315be171927a0a1b |
| Devanagari dictionary | 1,944 | 4bfb5fc511c24da3b1f3a582ae4e07ecd16601997b70b864bb34e111fc646cfe |

Total ≈ 20.5 MB, over the 10 MB rule. Also tried: v6 tiny detector 1.9 MB, v6 tiny recogniser 4.5 MB (no
Devanagari), text-line orientation 1.0 MB (did not beat our own orientation check). ppu-paddle-ocr 6.12.0 (MIT) was
read for reference; the pre- and post-processing here is our own TS.

## Patent watch

Searched Google Patents and the web for PP-OCR, DBNet (differentiable binarization), SVTR and CRNN-CTC. No patent
found that claims those methods; they are published papers (arXiv 1911.08947, 2205.00159, 1507.05717).

- CN114724144B (Baidu, granted 2024-02-09, CN only): reconstructing a de-noised image before recognition. We don't.
- CN113989806B (Kangxu, granted 2024-05-24, CN only): bank-card number reading with several preprocessed reads, DB
  detection, CRNN and a check-table retry. Our router (several reads plus a Verhoeff check) is loosely similar: on the
  watch list. Neither has a US or EP family found.

Apache-2.0's patent grant covers contributors' code. This is not legal advice.
