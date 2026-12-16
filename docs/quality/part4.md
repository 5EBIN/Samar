# Part 4 — PDF and image quality, before and after Part 3

Run "before": unthrottled, 40 items, page errors 0, off-host requests 0.
Run "after": unthrottled, 60 items, page errors 0, off-host requests 0.

## PDF compress (median per mode)

| run | mode | files | saved % (median) | saved % (total) | larger than input | kept original | text kept 100% | worst render MAD | ms (median) | peak MB (median) |
|---|---|---|---|---|---|---|---|---|---|---|
| before | lossless | 20 | 2.5 | 1.9 | 0 | 0 | 15/20 | 0 | 263.0 | 671.5 |
| before | strong | 20 | 40.2 | 57.5 | 0 | 8 | 8/20 | 21.19 | 874.0 | 688.5 |
| after | lossless | 20 | 2.5 | 1.9 | 0 | 0 | 15/20 | 0 | 264.0 | 749.0 |
| after | balanced | 20 | 13.2 | 54.1 | 0 | 0 | 15/20 | 4.2 | 614.0 | 766.0 |
| after | strong | 20 | 16.1 | 61.0 | 0 | 0 | 15/20 | 6.82 | 359.5 | 754.5 |

Pages with render MAD > 5 (mean absolute difference, 0–255):

| run | mode | file | page | MAD | % pixels > 40 |
|---|---|---|---|---|---|
| before | strong | pdf/pdfjs_wikipedia.pdf | 1 | 21.19 | 18.24 |
| before | strong | pdf/160F-2019.pdf | 1 | 18.36 | 12.75 |
| before | strong | pdf/issue6068.pdf | 1 | 14.94 | 10.4 |
| before | strong | pdf/issue1905.pdf | 1 | 13.9 | 10.14 |
| after | strong | pdf/photos.pdf | 6 | 6.82 | 0.22 |
| before | strong | pdf/photos.pdf | 6 | 6.66 | 0.03 |
| after | strong | pdf/freeculture.pdf | 1 | 6.57 | 4.25 |
| before | strong | pdf/annotation-text-widget.pdf | 1 | 5.44 | 4.07 |

## PDF merge / split / rotate / reorder / extract

| run | op | pages = expected | second reader (poppler) agrees | text same | order ok | rotate ok | outline in→out | links in→out |
|---|---|---|---|---|---|---|---|---|
| before | merge | 26=26 | True | True | – | – | [[0, 0], 0] | [[0, 0], 0] |
| before | merge | 7=7 | True | True | – | – | [[0, 0], 0] | [[0, 0], 0] |
| before | merge | 353=353 | True | True | – | – | [[58, 0], 0] | [[172, 0], 172] |
| before | merge | 151=151 | True | True | – | – | [[0, 0], 0] | [[0, 0], 0] |
| before | extract | 3=3 | True | True | – | – | [0, 0] | [0, 0] |
| before | organize | 13=13 | True | – | True | True | [0, 0] | [0, 0] |
| before | extract | 3=3 | True | True | – | – | [58, 0] | [172, 3] |
| before | organize freeculture.pdf | ERROR: TimeoutError: locator.waitFor: Timeout 300000ms exceeded. | | | | | | |
| before | extract | 3=3 | True | True | – | – | [0, 0] | [0, 0] |
| before | organize | 9=9 | True | – | True | True | [0, 0] | [0, 0] |
| before | extract | 1=1 | True | True | – | – | [0, 0] | [0, 0] |
| before | organize 160F-2019.pdf | skipped: only 1 page(s): the steps need 4 | | | | | | |
| before | extract | 3=3 | True | True | – | – | [0, 0] | [0, 0] |
| before | organize long-150.pdf | ERROR: TimeoutError: locator.waitFor: Timeout 300000ms exceeded. | | | | | | |
| after | merge | 26=26 | True | True | – | – | [[0, 0], 0] | [[0, 0], 0] |
| after | merge | 7=7 | True | True | – | – | [[0, 0], 0] | [[0, 0], 0] |
| after | merge | 353=353 | True | True | – | – | [[58, 0], 58] | [[172, 0], 172] |
| after | merge | 151=151 | True | True | – | – | [[0, 0], 0] | [[0, 0], 0] |
| after | extract | 3=3 | True | True | – | – | [0, 0] | [0, 0] |
| after | organize | 13=13 | True | – | True | True | [0, 0] | [0, 0] |
| after | extract | 3=3 | True | True | – | – | [58, 7] | [172, 3] |
| after | organize | 351=351 | True | – | True | True | [58, 58] | [172, 169] |
| after | extract | 3=3 | True | True | – | – | [0, 0] | [0, 0] |
| after | organize | 9=9 | True | – | True | True | [0, 0] | [0, 0] |
| after | extract | 1=1 | True | True | – | – | [0, 0] | [0, 0] |
| after | organize 160F-2019.pdf | skipped: only 1 page(s): the steps need 4 | | | | | | |
| after | extract | 3=3 | True | True | – | – | [0, 0] | [0, 0] |
| after | organize | 149=149 | True | – | True | True | [0, 0] | [0, 0] |

## Images (median per tool and setting)


Run "before": unthrottled, 109 items.

| tool | setting | n | saved % | SSIM (min) | metadata left where promised removed | alpha kept | larger than input | ms (median) | ms (max) | peak MB (max) |
|---|---|---|---|---|---|---|---|---|---|---|
| compress | WebP q72 (default) | 20 | 63.9 | 0.7874 | 0 | 4/4 | 3 | 474.5 | 2667 | 972 |
| compress | JPEG, smallest that looks the same | 20 | – | – | 0 | 0/4 | 0 | – | 0 | 0 |
| convert | to WebP | 20 | 48.6 | 0.7911 | 0 | 4/4 | 4 | 1059.0 | 6565 | 1113 |
| convert | to JPEG | 20 | 28.8 | 0.7848 | 0 | 0/4 | 5 | 1059.0 | 6565 | 1113 |
| convert | to PNG | 20 | -245.2 | 0.793 | 0 | 4/4 | 16 | 1059.0 | 6565 | 1113 |
| resize | 50% | 20 | 62.0 | 0.8514 | 0 | 3/4 | 2 | 758.5 | 3071 | 950 |
| compress | PNG lossless | 9 | – | – | 0 | 0/3 | 0 | – | 0 | 0 |
- error: compress img/2569067123_aca715a2ee_o.jpg: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/Landscape_6.jpg: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/Channel_digital_image_CMYK_color.jpg: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/flowers.jpeg: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/50020484-00001.png: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/alpha-premultiply-1024x768-paper.png: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/5_webp_a.webp: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/4.webp: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/gradients-rgb8.png: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/tbgn2c16.png: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/swiss.png: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/dot-and-lines.png: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/photo-13mp.jpg: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/photo-24mp.jpg: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/photo-13mp.png: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/gps.jpg: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/document-photo.jpg: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/screenshot.png: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/document.webp: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.
- error: compress img/photo-alpha.png: TimeoutError: locator.selectOption: Timeout 30000ms exceeded.

Run "after": unthrottled, 109 items.

| tool | setting | n | saved % | SSIM (min) | metadata left where promised removed | alpha kept | larger than input | ms (median) | ms (max) | peak MB (max) |
|---|---|---|---|---|---|---|---|---|---|---|
| compress | WebP q72 (default) | 20 | 63.9 | 0.7874 | 0 | 4/4 | 2 | 379.5 | 3190 | 1188 |
| compress | JPEG, smallest that looks the same | 20 | 63.8 | 0.7836 | 0 | 0/4 | 3 | 6142.5 | 19655 | 4076 |
| convert | to WebP | 20 | 48.6 | 0.7911 | 0 | 4/4 | 4 | 3081.0 | 7849 | 3369 |
| convert | to JPEG | 20 | 28.8 | 0.7848 | 0 | 0/4 | 5 | 3081.0 | 7849 | 3369 |
| convert | to PNG | 20 | -87.7 | 0.793 | 0 | 4/4 | 11 | 3081.0 | 7849 | 3369 |
| resize | 50% | 20 | 68.0 | 0.8514 | 0 | 3/4 | 0 | 1055.0 | 8264 | 1173 |
| convert | to AVIF | 14 | 51.7 | 0.7938 | 0 | 4/4 | 2 | 3232.5 | 7849 | 987 |
| compress | PNG lossless | 9 | 22.5 | 0.793 | 0 | 3/3 | 0 | 1868 | 4165 | 1651 |

Run "after-throttled": 4x CPU slowdown, 109 items.

| tool | setting | n | saved % | SSIM (min) | metadata left where promised removed | alpha kept | larger than input | ms (median) | ms (max) | peak MB (max) |
|---|---|---|---|---|---|---|---|---|---|---|
| compress | WebP q72 (default) | 20 | 63.9 | 0.7874 | 0 | 4/4 | 2 | 968.0 | 4619 | 979 |
| compress | JPEG, smallest that looks the same | 20 | 63.8 | 0.7836 | 0 | 0/4 | 3 | 26945.0 | 73860 | 3670 |
| convert | to WebP | 20 | 48.6 | 0.7911 | 0 | 4/4 | 4 | 6355.5 | 16013 | 2255 |
| convert | to JPEG | 20 | 28.8 | 0.7848 | 0 | 0/4 | 5 | 6355.5 | 16013 | 2255 |
| convert | to PNG | 20 | -87.7 | 0.793 | 0 | 4/4 | 11 | 6355.5 | 16013 | 2255 |
| resize | 50% | 20 | 68.0 | 0.8514 | 0 | 3/4 | 0 | 2157.0 | 14326 | 1038 |
| convert | to AVIF | 14 | 51.7 | 0.7938 | 0 | 4/4 | 2 | 5570.5 | 12275 | 903 |
| compress | PNG lossless | 9 | 22.5 | 0.793 | 0 | 3/3 | 0 | 2648 | 6270 | 1493 |

## Blur / redact: can the hidden area be recovered?

| run | tool | style | format | n | exact pixels left % (max) | high-pass correlation (max) | raw pixels found | outside SSIM (min) | metadata left |
|---|---|---|---|---|---|---|---|---|---|
| before | redact | Blur | PNG | 4 | 0.36 | 0 | 0 | 1 | 0 |
| before | redact | Blur | JPEG | 4 | 0.42 | 0.004 | 0 | 0.9917 | 0 |
| before | redact | Pixelate | PNG | 4 | 0.7 | 0.007 | 0 | 1 | 0 |
| before | redact | Pixelate | JPEG | 4 | 0.73 | 0.005 | 0 | 0.9917 | 0 |
| before | redact | Solid | PNG | 4 | 0.15 | 0 | 0 | 1 | 0 |
| before | redact | Solid | JPEG | 4 | 0.15 | 0.008 | 0 | 0.9917 | 0 |
| before | exif | – | – | 4 | 0 | 0 | 0 | 1 | 0 |
| after | redact | Blur | PNG | 4 | 0.36 | 0 | 0 | 1 | 0 |
| after | redact | Blur | JPEG | 4 | 0.42 | 0.004 | 0 | 0.9917 | 0 |
| after | redact | Pixelate | PNG | 4 | 0.7 | 0.007 | 0 | 1 | 0 |
| after | redact | Pixelate | JPEG | 4 | 0.73 | 0.005 | 0 | 0.9917 | 0 |
| after | redact | Solid | PNG | 4 | 0.15 | 0 | 0 | 1 | 0 |
| after | redact | Solid | JPEG | 4 | 0.15 | 0.008 | 0 | 0.9917 | 0 |
| after | exif | – | – | 4 | 0 | 0 | 0 | 1 | 0 |
