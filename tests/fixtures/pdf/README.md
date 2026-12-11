# pdf.js CVE-2024-4367 fixture

`cve-2024-4367.pdf` is used only by `tests/integration/pdfjs-cve.spec.ts`. It is a test file: it is never copied to `public/` or `out/`, and the build-output scan would flag it if it were.

**Status (2026-12-11): not added yet.** Adding it from the build sandbox was refused, so it is added by hand before the pre-launch gate. The gate (`scripts/run-browser-checks.sh`) fails while this file is missing.

## Source

- Public proof of concept: https://github.com/LOURC0D3/CVE-2024-4367-PoC (commit `1a80ecc993796d46d64813b514fe100da06d7db3`, 2024-06-07). The repository has no licence file; the fixture is a test input only and is not shipped.
- Advisory: https://github.com/advisories/GHSA-wgrm-67xf-hhpq

## How to make it

Generate the PDF with the PoC's script and a harmless payload that the test watches for:

```bash
python3 CVE-2024-4367.py 'window.__pwned=1;'
cp poc.pdf tests/fixtures/pdf/cve-2024-4367.pdf
shasum -a 256 tests/fixtures/pdf/cve-2024-4367.pdf
```

Then record the sha256 here:

- sha256: (fill in when added)
