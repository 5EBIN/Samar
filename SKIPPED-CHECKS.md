# Checks not run yet

Sebin's instruction (2026-12-11): skip checks that cannot be done now, go ahead, and list them here.
Each entry says why it was skipped and how to run it. No test was weakened or deleted to skip it.

| Check | Why skipped | How to run |
|---|---|---|
| `check.mjs legacy` (real Chromium) | The build sandbox could not download Playwright's Chromium (network setting blocked `cdn.playwright.dev`). No GitHub Actions, per Sebin. | `npx playwright install chromium && npm run check:legacy` |
| `check.mjs site` at 390 and 1280 | Same: needs Chromium. | `npm run build && npm run serve & npm run check:site -- http://127.0.0.1:4173` |
| Playwright integration and security tests (zero-network, headers in a browser, Trusted Types, offline PWA) | Same: needs Chromium. | `npx playwright test` |
| M1 checkpoint screenshots (home, a PDF tool, the generator, the RAG tool at 390 and 1280) | Same: needs Chromium. | `npx playwright test tests/e2e/screenshots.spec.ts` |
