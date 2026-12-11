# Checks not run yet

Sebin's instruction (2026-12-11): skip checks that cannot be done now, go ahead, and list them here.
Each entry says why it was skipped and how to run it. No test was weakened or deleted to skip it.

| Check | Why skipped | How to run |
|---|---|---|
| `check.mjs legacy` (real Chromium) | The build sandbox could not download Playwright's Chromium (network setting blocked `cdn.playwright.dev`). No GitHub Actions, per Sebin. | `npx playwright install chromium && npm run check:legacy` |
| `check.mjs site` at 390 and 1280 | Same: needs Chromium. | `npm run build && npm run serve & npm run check:site -- http://127.0.0.1:4173` |
| Playwright `chromium` project: 69 tests in 6 files (zero-network on every route, Trusted Types in the browser, frozen globals, offline PWA, kit parity, screenshots) | Same: needs Chromium. Tried again on 2026-12-11 after the hosts were allowed; the download was still refused with HTTP 403. | `npx playwright install chromium && npx playwright test --project=chromium` |
| Headers, routes, sitemap, robots, llms.txt (Playwright `api` project) | Not skipped: runs without a browser, 144 pass. | `npx playwright test --project=api` |
| M1 checkpoint screenshots (home, a PDF tool, the generator, the RAG tool at 390 and 1280) | Same: needs Chromium. | `npx playwright test tests/e2e/screenshots.spec.ts` |
| pdf.js CVE-2024-4367 proof of concept | Needs Chromium, and the public PoC PDF is not in the repo yet. The spec skips itself until `tests/fixtures/pdf/cve-2024-4367.pdf` exists. | Add the PoC file, then `npx playwright test tests/integration/pdfjs-cve.spec.ts` |
| `npm audit signatures` (security check 11) | The network refused `tuf-repo-cdn.sigstore.dev` (HTTP 403). | `npm audit signatures` |
| Per-tool behaviour tests (each tool's inputs and outputs) | They come with each tool's port in M2 and M3; M1 only proves the legacy bridge mounts every tool. | `npm test` once added |
| Engine allow-list for the worker host (security check 1) | The worker host is built in M2. | `npm test` once added |
