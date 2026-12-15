# Image codecs at equal quality (group 10 part 3.1)

Each encoder searched for the smallest file with SSIM ≥ 0.98 against the original (our SSIM, lib/ssim.ts, images above 4 MP compared at ≤ 4 MP). Chromium 147 on 4 cores, unthrottled. AVIF above 4 MP is one encode at quality 50 (marked *), because each search step takes 10–40 s single-threaded.

| image | MP | original | canvas-jpeg | mozjpeg | canvas-webp | webp | avif |
|---|---|---|---|---|---|---|---|
| 2569067123_aca715a2ee_o.jpg | 6.1 | 810 KB | 334 KB q49 99 ms | 308 KB q63 606 ms | 314 KB q79 498 ms | 315 KB q79 624 ms | 134 KB q50 5481 ms |
| Landscape_6.jpg | 0.3 | 134 KB | 103 KB q87 5 ms | 123 KB q90 109 ms | 87 KB q84 37 ms | 87 KB q84 41 ms | 71 KB q63 446 ms |
| Channel_digital_image_CMYK_color.jpg | 0.2 | 714 KB | 55 KB q83 3 ms | 59 KB q87 73 ms | 45 KB q80 27 ms | 45 KB q80 25 ms | 37 KB q58 320 ms |
| flowers.jpeg | 2.1 | 83 KB | 14 KB q20 40 ms | 8 KB q20 161 ms | 7 KB q20 128 ms | 7 KB q20 139 ms | 1 KB q20 2645 ms |
| 50020484-00001.png | 5.8 | 84 KB | 250 KB q20 89 ms | 125 KB q20 417 ms | 191 KB q20 416 ms | 190 KB q20 665 ms | 47 KB q50 38717 ms |
| alpha-premultiply-1024x768-paper.png | 0.8 | 255 KB | 45 KB q50 22 ms | 31 KB q44 72 ms | 103 KB q20 115 ms | 101 KB q20 144 ms | 24 KB q28 823 ms |
| 5_webp_a.webp | 0.1 | 68 KB | 24 KB q88 2 ms | 31 KB q90 34 ms | 40 KB q21 15 ms | 36 KB q21 38 ms | 16 KB q39 323 ms |
| 4.webp | 0.8 | 173 KB | 248 KB q82 13 ms | 271 KB q89 270 ms | 142 KB q44 98 ms | 142 KB q44 111 ms | 144 KB q44 1652 ms |
| gradients-rgb8.png | 1.0 | 777 KB | 7 KB q20 12 ms | 4 KB q20 81 ms | 3 KB q20 60 ms | 3 KB q20 93 ms | 1 KB q20 369 ms |
| tbgn2c16.png | 0.0 | 2 KB | 1 KB q65 0 ms | 1 KB q81 2 ms | 1 KB q35 1 ms | 0 KB q32 1 ms | 1 KB q38 8 ms |
| swiss.png | 0.0 | 3 KB | 2 KB q77 0 ms | 1 KB q83 3 ms | 1 KB q20 1 ms | 0 KB q20 1 ms | 0 KB q28 6 ms |
| dot-and-lines.png | 0.0 | 0 KB | 2 KB q71 0 ms | 1 KB q75 3 ms | 1 KB q20 1 ms | 0 KB q20 1 ms | 0 KB q20 19 ms |
| photo-13mp.jpg | 13.7 | 1841 KB | 529 KB q44 264 ms | 487 KB q58 1401 ms | 446 KB q77 1057 ms | 447 KB q77 1238 ms | 203 KB q50 9303 ms |
| photo-24mp.jpg | 29.4 | 3121 KB | 622 KB q27 501 ms | 531 KB q35 2299 ms | 465 KB q45 1967 ms | 466 KB q45 2631 ms | 312 KB q50 16509 ms |
| photo-13mp.png | 13.7 | 21361 KB | 505 KB q42 182 ms | 462 KB q57 1762 ms | 428 KB q76 1267 ms | 429 KB q76 1453 ms | 202 KB q50 9131 ms |
| gps.jpg | 6.1 | 810 KB | 334 KB q49 76 ms | 308 KB q63 585 ms | 313 KB q79 517 ms | 313 KB q79 595 ms | 134 KB q50 4589 ms |
| document-photo.jpg | 1.1 | 149 KB | 142 KB q61 18 ms | 132 KB q74 196 ms | 230 KB q89 117 ms | 230 KB q89 143 ms | 148 KB q74 1723 ms |
| screenshot.png | 1.8 | 1039 KB | 172 KB q74 25 ms | 150 KB q82 250 ms | 150 KB q92 159 ms | 150 KB q92 200 ms | 122 KB q82 1117 ms |
| document.webp | 1.3 | 136 KB | 127 KB q74 17 ms | 100 KB q80 272 ms | 64 KB q76 115 ms | 66 KB q77 117 ms | 59 KB q57 1158 ms |
| photo-alpha.png | 2.1 | 2597 KB | 150 KB q74 49 ms | 151 KB q81 268 ms | 124 KB q85 241 ms | 124 KB q85 258 ms | 81 KB q63 1805 ms |

MozJPEG vs canvas JPEG at the same SSIM: median -8% size, smaller on 15 of 20 images. AVIF vs canvas JPEG: median -50%.

## PNG, lossless

| image | canvas PNG | OxiPNG level 2 | saved | pixels identical | time |
|---|---|---|---|---|---|
| 50020484-00001.png | 365 KB | 71 KB | 80% | yes | 1274 ms |
| alpha-premultiply-1024x768-paper.png | 303 KB | 197 KB | 35% | yes | 779 ms |
| gradients-rgb8.png | 1334 KB | 666 KB | 50% | yes | 1767 ms |
| tbgn2c16.png | 2 KB | 2 KB | 19% | yes | 3 ms |
| swiss.png | 5 KB | 3 KB | 48% | yes | 7 ms |
| dot-and-lines.png | 1 KB | 0 KB | 79% | yes | 9 ms |
| photo-13mp.png | 16315 KB | 9034 KB | 45% | yes | 24561 ms |
| screenshot.png | 1704 KB | 672 KB | 61% | yes | 1429 ms |
| photo-alpha.png | 2248 KB | 1571 KB | 30% | yes | 2409 ms |
