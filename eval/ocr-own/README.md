# Your own pages for the OCR comparison

Put real photos and scans here, one folder per language: `eng/`, `ara/`, `hin/`.

For each image, add a text file with the same name holding exactly what the page says (the ground truth):

```
ara/receipt-1.photo.jpg   the image (.jpg, .jpeg, .png or .webp)
ara/receipt-1.txt         what it says, typed out, lines in reading order
```

Put `.photo` or `.scan` before the extension to say how it was captured (no mark means photo), and `.table`,
`.multi` or `.small` after the name to say what kind of page it is, for example `hin/form-2.table.scan.png`.

Then run:

```
npm run ocr:own                      # baseline, PSM 3, clean-up
OWN_CONFIGS=baseline,psm3,cleanup,best npm run ocr:own
```

The table is written to `eval/ocr-own/results.md` and printed. Images, text files and results in this folder are
ignored by git, so your pages stay on your computer unless you choose to commit them.
