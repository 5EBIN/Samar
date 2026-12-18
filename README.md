# Samar

Free browser tools that never upload your files. PDFs, images, spreadsheets, prompts, resumes and developer data are processed in the tab with WebAssembly, Web Workers and the browser's own engines. No account, no server-side processing.

Live: https://samar.orchideai.com · Code: https://github.com/5EBIN/Samar · Licence: Apache-2.0 · Status: pre-release

Samar was called Localkit until 18 December 2026.

> "Generative AI without AI": Samar helps people and AI agents work with AI, but runs **no generative language model**. Where meaning matters it uses small static embedding models (about 8 MB) on the device.

---

## Why

| Problem with typical online tools | Samar |
|---|---|
| Files are uploaded to a server | Your files never leave your device: they are processed in the tab, and the page's Content Security Policy blocks requests to other sites (`connect-src 'self'`) |
| Hundreds of thin tools | Fewer tools, each tested and documented, with a guide for every tool |
| Opaque scores (ATS checkers, linters) | Deterministic scores; every point shows why and how to fix it |
| AI features that send your data to an API | No LLM calls; static embeddings run locally |

Verify it yourself: open DevTools → Network, use any tool, and check that no request carries your file.

Analytics: anonymous page views via Vercel Web Analytics. No cookies, no cross-site tracking, and nothing you put into a tool is collected. The script and its requests stay on our own origin (`/_vercel/insights/*`); `public/va-init.js` cuts query strings and `#` parts from the reported address, drops custom events, and sends nothing when the browser sends Global Privacy Control. What Vercel records: [Vercel Web Analytics privacy and compliance](https://vercel.com/docs/analytics/privacy-policy).

## Tools

Featured: **Search your files (local RAG)** · **Landing page generator** (brief → six designs, brand colour picker, HTML export).
Also: PDF (compress, merge, split, organize, images to PDF, sign, to text/Markdown, secure redaction, OCR), images (compress, compress to KB, convert, resize, EXIF removal, blur), AI and prompts (prompt library with agent loops, token counter, PII redactor, prompt linter, schema to prompt), ATS and resume checker, data (Excel/CSV, JSON/CSV, join, split, merge, anonymise), developer (JSON, diff, regex, JWT/Base64, timestamps, Markdown, JSON to TypeScript), files (ZIP, AES-256 encryption), QR and passwords, design (portfolio PDF, sketch to SVG, sun path and climate), research and surveys for small businesses (NPS/CSAT/CES calculator, sample size calculator, feedback and review analyser with sentiment and themes).

The tool count shown on the site is computed from the registry. The background remover and speech to text are built but switched off until they pass the pre-launch browser gate.

## Architecture

```
Engine adapter  →  wraps exactly one library; the only place it is imported
Tool manifest   →  slug, accepted types, limits, options schema (zod), pipeline, SEO meta
Registry        →  built at build time from static imports; generates routes, sitemap,
                   schema.org, llms.txt, WebMCP tools and /licenses
Worker host     →  one Web Worker (Comlink) runs engines; allowlisted engine ids only
```

Stack: Next.js App Router (static export), TypeScript, Tailwind, next-intl, Serwist (PWA), Comlink, zod. Engines: pdf-lib, pdf.js (`isEvalSupported:false`), @jsquash, fflate, Transformers.js / onnxruntime-web, tesseract.js. All permissively licensed; see `/licenses`.

### Invariants (enforced in CI)

1. No user file or text leaves the device. Playwright asserts that no request goes to another origin, and that the only analytics requests are page views to `/_vercel/insights/*` on our origin with no query string, no hash, no cookies and nothing typed or picked in any tool (`tests/e2e/analytics.spec.ts`).
2. No library is imported outside its engine adapter.
3. No `eval`, `new Function` or imports from strings; Trusted Types required.
4. Tool output is never injected as HTML; SVG and Markdown go through DOMPurify.
5. Engines and models load only when a tool opens, and every asset is sha256-verified.
6. Same input gives the same score.
7. No horizontal scroll at 390, 720 or 1280 px.
8. Every claim on a page is true at runtime.

---

## Technical disclosure

This section describes Samar's methods in enough detail to reimplement them. It is published as prior art. First published: **[DATE OF FIRST PUBLIC COMMIT]**.

### 1. Landing page generator (brief → page, no language model)

**Input:** product name, headline, one-line description, 3–6 features (`Title: description`), goal (`sell` = sign-ups with pricing, `lead` = no pricing), style (`auto | clean | editorial | bold`), light or dark.
**Output:** six distinct, valid, responsive single-file HTML pages, generated deterministically from the brief and a seed in under 150 ms on a laptop CPU.

**1.1 Brief matching.** The brief text is embedded with a static embedding model (blink-8M: token-table lookup, mean pooling, L2 normalisation). Cosine similarity against a build-time index of described moods, palettes, font pairs and section variants gives a mood (e.g. trust, care, nature, energy) with a base hue, and a style family. A keyword lexicon (regular expressions → mood, hue) is the fallback.

**1.2 Style families.** A family fixes heading font, body font, corner radius, heading weight, letter-spacing and type-scale ratio (Editorial 1.333, Clean and Bold 1.25). Each section variant is tagged with the families it fits; only tagged variants are combined, which keeps every page visually coherent.

**1.3 Section library.** Each variant is `{kind, families, density 1–3, dark?, accent?, hasImage?, render(content)}`. Kinds: nav, hero, logos, features, stats, quote, pricing, FAQ, call to action, footer. Rendering inserts escaped brief content into fixed markup.

**1.4 Grammar.** `page → nav hero [logos] MIDDLE cta footer`. MIDDLE is enumerated from: optional logos, optional stats, features (1 or 2 different layouts), quote placed early or after features, pricing when goal = sell, optional FAQ. For each plan and each hero variant, three random fills (seeded Lehmer generator, `s = s·16807 mod 2³¹−1`) choose the remaining variants.

**1.5 Hard rules (candidates are rejected):**
- social proof (quote) comes before pricing;
- no two dark or accent bands are adjacent;
- two feature sections must use different layouts;
- MIDDLE length is between 4 and 7;
- grid column count divides item count (multiples of 3 → 3 columns, otherwise 2).

**1.6 Energy score.** For sections between nav and footer with densities `d₁…dₙ`:

```
E = Σ|dᵢ − dᵢ₋₁|                 rhythm: alternate dense and calm sections
  + 2.0 · hasQuote               social proof
  + 0.8 · hasLogos
  + 0.6 · heroHasImage
  + 0.25 · distinctVariantCount
  + 0.5 · hasFAQ
  − 1.2 · |middleLength − 5|
```

**1.7 Diversity selection (maximal marginal relevance).** Candidates are sorted by E. Each candidate's key is its list of `kind:variant` items. Similarity between two candidates = weighted count of shared items (hero variant weight 3, others 1) ÷ (key length + 2). Starting from the top candidate, repeatedly add the candidate that maximises `0.55 · E/E_max − 0.45 · max similarity to those already chosen`, until six are chosen. Candidates are compared only with each other.

**1.8 Colour.** The base hue h comes from the brief match, or from a user-picked brand colour converted sRGB → OKLab → OKLCH (its hue and chroma are kept; chroma is clamped to 0.03–0.20 and lightness is replaced). From h, all tokens are computed in OKLCH with fixed lightness steps so contrast holds for any hue. Light: background L 99.3, alternate 96.5, ink 19, muted 44, accent 52 (Editorial 42), chroma 0.16 (0.09 for luxury moods). Dark: background L 15, ink 96, accent 74. With a matched hue, the six options shift it by 0, 0, +12, −12, +24, −24 degrees; with a user colour, all six keep it exactly. A WCAG/APCA check adjusts text lightness if a pair fails.

**1.9 Output.** CSS is scoped to a `.pg` wrapper that is a CSS container (`container-type: inline-size`). Layouts respond to container width (`cqi` units, `@container` rules), so the same markup works in thumbnails, previews and the exported page. Previews render in Shadow DOM and thumbnails scale with CSS `zoom`. The export is one HTML file with no scripts.

### 2. Local search and RAG prompt builder

**2.1 Chunking.** PDF text comes from pdf.js page by page. Plain text, Markdown and HTML (via DOMParser `textContent`) are split on blank lines into paragraphs, with a new chunk starting at a Markdown heading or when the chunk would exceed about 120 words. CSV/TSV rows and JSON array items become one chunk each, serialised as `column: value · …`. Each chunk keeps its source file and location (paragraph range, row or item).

**2.2 Keyword index.** Tokens are lower-cased, NFKD-normalised Unicode letter/digit runs, with stop words removed and a light suffix stemmer (`-ingly -edly -ings -ing -ied/-ies→y -ed -es -s` on words longer than four letters). Ranking is BM25 with k₁ = 1.2 and b = 0.75, `idf = ln(1 + (N − n + 0.5)/(n + 0.5))`.

**2.3 Semantic index.** Each chunk is embedded with blink-8M (int8 weights). Vectors are stored as binary codes; search uses Hamming distance, then rescores the top candidates with int8 or float vectors. Keyword and semantic rankings are merged by reciprocal rank fusion (k = 50). blink-code-16M is used when the files are source code.

**2.4 Prompt with sources.** The top k chunks (k = 1–10, chosen by the user) are numbered `[1]…[k]` with source and location, under fixed instructions: answer only from the sources, cite `[n]` after each claim, reply "Not in the provided sources" when the answer is missing, use no outside knowledge. The token count is shown before copying. Nothing is sent anywhere; the user pastes the prompt into a model of their choice.

### 3. Static embedding runtime

A static model is a token-embedding table plus a tokenizer. Text is tokenised with the model's Hugging Face tokenizer (no special tokens), token vectors are looked up and mean-pooled, then L2-normalised. A build test compares outputs with the reference Python implementation on a fixed sentence set ("golden vectors"). Model files are pinned by revision, sha256-verified and self-hosted.

### 4. Sentiment without a language model

Each comment is scored by VADER (rule-based lexicon with negation, intensifier, contrast and punctuation rules; JS port verified against the Python reference) and by a static-embedding vote (cosine to hand-written positive and negative anchor sentences). A comment is labelled Positive or Negative only when both agree; otherwise it is Unsure. Themes come from clustering the same embeddings.

### 5. Deterministic scoring for resumes

The ATS checker scores out of 100: keywords 35, requirement coverage 25, sections 15, bullet quality 15, job title 10. Requirement coverage maps each job requirement to the most similar resume bullet by embedding cosine (Strong / Partial / Missing). The same input always gives the same score, and every point shows its reason.

---

## Development

```bash
npm ci --ignore-scripts      # install scripts are blocked; allowlisted engines run explicitly
npm run dev
npm run build                # static export, then the output scan, service worker and the HTML and inline-style check
npm test                     # unit and security tests (Vitest)
npm run test:api             # headers, routes and page checks, no browser needed
npm run check:all            # everything above plus lint and typecheck
scripts/run-browser-checks.sh  # pre-launch gate: every check that needs Chromium
```

Decisions are recorded with dates in [docs/DECISIONS.md](docs/DECISIONS.md). Checks that have not run yet, and how to run them, are in [SKIPPED-CHECKS.md](SKIPPED-CHECKS.md). The project is not done until the pre-launch gate passes.

Rules for contributors: one engine adapter per library; permissive licences only (MIT, Apache-2.0, BSD, ISC, OFL, CC0, Zlib); every tool ships with at least one guide; never add code that sends user data off the device.

## Licence and trademarks

Code: Apache-2.0 (see `LICENSE`, including its patent grant). Third-party engines and models keep their own licences, listed on `/licenses`.
The names "Samar" and "Orchide" and their logos are not licensed under Apache-2.0; forks must use their own name and domain.

## Privacy

Files are processed on your device and are never received by us. We count anonymous page views with Vercel Web Analytics: no cookies, no cross-site tracking, and nothing you put into a tool is collected. The privacy policy (v1.7) and terms (v1.5) are on the site (source in `content/legal/`). Pages exported from the landing page generator and the Website maker carry their fonts inside them; the site serves its fonts from its own address.

## Contact

Samar is run by Sebin Shaiju, who is the controller under the privacy policy. Questions, privacy requests and bug reports: orchideai.team@gmail.com.
