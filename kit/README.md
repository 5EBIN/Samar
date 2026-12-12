# localkit-migrate

Moved everything in `tools-demo.html` (kept in `kit/demo/`) into the Next.js site. The move is finished: all 51 tools
are ported, and the extractor, the runtime transforms and the legacy bridge were removed in M3 (2026-12-12; they are in
git history). What remains is the parity checker.

| Piece | File | What it does |
|---|---|---|
| **Checker** | `check.mjs` | `site`: visits every route of the Next site (errors, CSP or Trusted Types messages in the console, `<h1>`, name in page or title, no off-origin requests, no horizontal scroll at 390/1280, sitemap complete, home tool count). `demo`: the same checks on the demo, to validate the checker. Tools with status "off" are skipped |
| **Embedding engine** | `engines/static-embed/` | blink-8M-style static embeddings in the browser: sha256 check, safetensors reader (F32/F16/I8), mean pooling + L2, binary codes + Hamming, cosine rescoring |

## Run

```bash
npm run build && npx serve out &        # or the Playwright web server
node kit/check.mjs site . http://localhost:3000
node kit/check.mjs demo . kit/demo/tools-demo.html
```

`check.mjs` exits 1 on any failure. `tests/e2e/site-check.spec.ts` runs `site` mode in Chromium.
