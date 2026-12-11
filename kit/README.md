# localkit-migrate

Moves everything in `tools-demo.html` into the Next.js site and proves nothing was lost.

| Piece | File | What it does |
|---|---|---|
| **Extractor** | `extract.mjs` | Loads the demo headless, reads its live registry (`window.__LK`), writes manifest, content, prompts and the legacy runtime |
| **Mapper** | `manifest/routes.json`, `manifest/tools.json` (generated) | Demo id → Next route (`pdfcompress` → `/pdf/compress-pdf`), category slug, keywords, status, guides, and **engines detected from each tool's code** |
| **Checker** | `check.mjs` | `legacy`: mounts all tools from the runtime with no CDN. `site`: visits every route of the Next site (errors, `<h1>`, name in page or title, no off-origin requests, no horizontal scroll at 390/1280, sitemap complete, home tool count). `demo`: same checks on the demo, to validate the checker |
| **Legacy bridge** | `legacy/LegacyTool.tsx`, `legacy/page.example.tsx` | Runs the already-written tool code inside Next unchanged; one static page per tool from the manifest |
| **Embedding engine** | `engines/static-embed.ts` | blink-8M-style static embeddings in the browser: sha256 check, safetensors reader (F32/F16/I8), mean pooling + L2, binary codes + Hamming, cosine rescoring |

## Run

```bash
npm i -D playwright@1.49.1          # in the Localkit repo
node extract.mjs path/to/tools-demo.html .
# copy vendor files to public/vendor/... exactly as listed in legacy/assets.json (self-hosted, CSP-safe)
cp legacy/legacy-runtime.js legacy/legacy.css public/legacy/
LK_VENDOR=public/vendor node check.mjs legacy .     # all tools mount, zero CDN requests
next build && next start &
node check.mjs site . http://localhost:3000         # parity: every route, sitemap, counts
```

`check.mjs` exits 1 on any failure, so put `site` mode in CI after `next build`.

## Generated layout

```
manifest/tools.json   manifest/routes.json
content/guides/*.mdx  content/legal/*.mdx   (frontmatter + HTML body; blog posts as blog-*.mdx)
prompts/*.json
legacy/legacy-runtime.js  legacy/legacy.css  legacy/assets.json
```

## Strangler plan

1. Ship every tool through `<LegacyTool>` first: the site has full parity on day one.
2. Port tools one by one to `engines/*` + `tools/*` manifests (handoff §4). A ported tool stops using `legacyId`.
3. When no tool uses `legacyId`, delete `legacy/` and the runtime. `check.mjs site` must stay green throughout.

Legacy limits to remove while porting: the runtime injects library `<script>` tags (allowed by `script-src 'self'` but not invariant I2), renders HTML strings, and works only on the main thread.

## Status (counts come from manifest/tools.json; tests/content/counts.test.ts keeps this in step)

- Extract: 51 tools · 26 guides · 3 posts · 2 legal · 15 prompts. Engines detected: pdf-lib, pdfjs-dist, qrcode-generator, marked, dompurify, fflate, html-to-image.
- `check.mjs legacy` and `check.mjs site` need a real Chromium; see SKIPPED-CHECKS.md in the repo root for where they last ran.
- `check.mjs demo`: passes except tools whose libraries load from a CDN that the test sandbox blocks (expected; the site self-hosts them).
- `static-embed.ts`: golden-vector test against Python Model2Vec passes for blink-8M (cosine 1.000 on every input). The int8 path is untested.
- Coverage warning to fix: **26 tools have no guide yet** (rule §9.1); the checker lists them.
