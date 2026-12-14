# Prototype: page tree → React / Vue emitter (temporary)

Status: **prototype, not wired into the app.** Kept on branch `proto/emitter` for Duet to build the real feature from.
Delete this folder once the feature lands. Written 2026-12-15.

## What it does

The landing page generator already builds every page as one element tree (`tools/uigen/vdom.ts`) plus CSS
(`Page = { css, tree }`), and prints it with `toHtml`. `emit.ts` adds two more printers for the same tree:

- `emitReact(tree, css, title)` → a Vite + React project: one component per top-level part (nav, hero, each section,
  cta, footer), all user text and user attributes (`href`, `src`, `alt`, `aria-label`) moved to `src/content.json`,
  page CSS unchanged in `src/page.css`.
- `emitVue(tree, css, title)` → the same as a Vite + Vue project (`.vue` single-file components).
- "Lite" hash-consing: parts with the same structure (text blanked) share one component.

No parser, no design import: input is only our own tree (patent watch unchanged).

## Results (clinic + café contact-sheet briefs, 12 options each, + 2 injection pages = 26 pages)

| Check | Result |
|---|---|
| Vite builds | 52 / 52 pass (26 React, 26 Vue), ~0.45 s each |
| DOM vs HTML export (`.pg` outerHTML) | 52 / 52 identical at 1280 and 390 |
| Pixels vs HTML export (full page, pixelmatch) | 52 / 52 identical, 0 % difference |
| Deterministic (same input twice → same files) | yes, all |
| Injection brief (`<script>`, `{{ }}`, `${}`, `</template>` in name/headline) | rendered as text; 0 dialogs |
| JS size | React 145–153 KB, Vue 62–69 KB (framework runtime) |
| Dedup hits (lite hash-consing) | 0 of 246 parts — not worth keeping |

See `mapper-compare.png`, `manifest.json`, `builds.json`, `render.json`.

Bug found and fixed: in Vue, a line break between text and a tag renders as a space; mixed text/tag children are
printed inline.

## Known gaps (for the real feature)

1. Output is verbose (one `{t[i]}` per line, ~650 lines for a café page) — run Prettier, print short text inline.
2. Content is numbered slots (`t[3]`); use named fields and arrays (`items[0].price`, rendered with `map` / `v-for`).
   Products (n items with images) need this first.
3. Fonts: the CSS references self-hosted font files; the project should copy them into `src/fonts/` and add NOTICE.
4. Drop the hash-consing dedup (0 hits).
5. Output licence: CC0 1.0 for generated code (see the guardrails decided on 2026-12-15).

## How to run

```bash
npm run prepare-content          # once, for a fresh clone
npx vitest run --config proto/emitter/vitest.config.ts   # writes /tmp/proto/<page>/{export.html,react,vue}
# build + compare (needs react, react-dom, vue, vite, @vitejs/plugin-react, @vitejs/plugin-vue, pixelmatch, pngjs,
# playwright in a scratch folder; these are NOT added to package.json)
node proto/emitter/harness/build.mjs    # Vite-builds every project → /tmp/proto/builds.json
node proto/emitter/harness/render.mjs   # DOM + pixel compare at 1280/390 → /tmp/proto/render.json
node proto/emitter/harness/shots.mjs    # side-by-side image
```
The harness expects `node_modules` beside each emitted project (see build.mjs).
