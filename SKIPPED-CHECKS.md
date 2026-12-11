# Checks not run yet

Sebin's instruction (2026-12-11): skip checks that cannot be done now, go ahead, and list them here.
Each entry says why it was skipped and how to run it. No test was weakened or deleted to skip it.

**2026-12-11, plan change:** every check that needs a browser now runs in one pre-launch gate, `bash scripts/run-browser-checks.sh` (or `npm run gate`), on Sebin's laptop. The project is not done until it prints `GATE PASSED`. Until then, the non-browser checks listed in `docs/DECISIONS.md` stand in for them.

| Check | Why skipped | How to run |
|---|---|---|
| `check.mjs legacy` (real Chromium) | The build sandbox could not download Playwright's Chromium (network setting blocked `cdn.playwright.dev`). No GitHub Actions, per Sebin. | `npx playwright install chromium && npm run check:legacy` |
| `check.mjs site` at 390 and 1280 | Same: needs Chromium. | `npm run build && npm run serve & npm run check:site -- http://127.0.0.1:4173` |
| Playwright `chromium` project: 69 tests in 6 files (zero-network on every route, Trusted Types in the browser, frozen globals, offline PWA, kit parity, screenshots) | Same: needs Chromium. Tried again on 2026-12-11 after the hosts were allowed; the download was still refused with HTTP 403. | `npx playwright install chromium && npx playwright test --project=chromium` |
| Headers, routes, sitemap, robots, llms.txt (Playwright `api` project) | Not skipped: runs without a browser, 144 pass. | `npx playwright test --project=api` |
| M1 checkpoint screenshots (home, a PDF tool, the generator, the RAG tool at 390 and 1280) | Same: needs Chromium. | `npx playwright test tests/e2e/screenshots.spec.ts` |
| pdf.js CVE-2024-4367 proof of concept | Needs Chromium, and the fixture PDF could not be added from the build sandbox (refused). `tests/fixtures/pdf/README.md` says how to make it; the pre-launch gate fails until it exists. | `bash scripts/run-browser-checks.sh` |
| `npm audit signatures` (security check 11) | The network refused `tuf-repo-cdn.sigstore.dev` (HTTP 403). | `npm audit signatures` |
| Per-tool behaviour tests (each tool's inputs and outputs) | They come with each tool's port in M2 and M3; M1 only proves the legacy bridge mounts every tool. | `npm test` once added |
| ~~Engine allow-list for the worker host (security check 1)~~ | Done in M2 (2026-12-11): `tests/security/worker-host.test.ts`. | `npm test` |
| Ported tools in a real browser (`tests/e2e/ported-tools.spec.ts`, starting with Search your files: the meaning model loads only when turned on, from `/models/v1`, with no off-origin request) | Needs Chromium. The same logic runs in Node: the golden test, the static-embed tests and the rag tests. | `npx playwright test tests/e2e/ported-tools.spec.ts` (part of `npm run gate`) |
| Landing page generator in a real browser (same spec): six shadow-root previews with adopted style sheets, no `<style>` or style attribute, Export HTML with the fonts embedded, a 1280 px PNG through html-to-image, no CSP or Trusted Types report, no off-origin request | Needs Chromium. Node covers the page builder (same pages as the demo), escaping, the DOM build (jsdom), CSV, tokens and the font CSS. | `npx playwright test tests/e2e/ported-tools.spec.ts` (part of `npm run gate`) |
| Images to PDF and Sign PDF in a real browser (same spec): the sample image to a one-page PDF; a typed signature in the page preview and the signed file | Needs Chromium (canvas, pdf.js rendering, the signature pad). Node covers the layout, the placement, the page count and the PNG check with pdf-lib. | `npx playwright test tests/e2e/ported-tools.spec.ts` (part of `npm run gate`) |
| PDF to text and Redact PDF in a real browser (same spec): the sample's Markdown and download; the sample letter marked, a box drawn by hand, flattened, and the saved file searched for the redacted word; with pdf.js blocked, the plain "could not load its engine" message and a working retry (handoff §22) | Needs Chromium (pdf.js rendering, canvas, the pointer). Node covers the text and Markdown, finding matches, the rebuilt file (redacted text absent from every stream, including through a link to the redacted page), metadata, and the load-failure handling. | `npx playwright test tests/e2e/ported-tools.spec.ts` (part of `npm run gate`) |
