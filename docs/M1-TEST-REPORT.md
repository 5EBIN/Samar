# M1 test report (2026-12-11)

| Suite | Passed | Failed | Skipped (not run) |
|---|---|---|---|
| Vitest unit and security (14 files) | 197 | 5 | 0 |
| Playwright `api` project (headers, routes, sitemap, robots, llms.txt) | 144 | 0 | 0 |
| Playwright `chromium` project (6 files) | 0 | 0 | 69 (no Chromium, see SKIPPED-CHECKS.md) |
| Build checks: postbuild grep, vendor hashes, ratchet | 1052 files, 211 hashes, 0 problems | 0 | |
| Licence check | 390 packages, 15 listed exceptions | 0 | |
| Lint (ESLint on emitted JS) and typecheck (app and tests) | pass | 0 | |

## The 5 failing tests (left unchanged; waiting for Sebin)

1. `content-counts › kit/README.md states only the registry tool count`: the README's "26 tools have no guide yet" is a coverage fact, not a tool count; the test's pattern catches it.
2. `content-counts › the demo meta description matches the registry`: the first `<meta name="description">` in the demo is a template string inside the generator. The demo's real meta says 51 tools.
3. `pdfjs › the bridge forces isEvalSupported:false…`: the shim does force both flags after the caller's options (line 23 to 25); the test's order check finds the word in the comment on line 4 first.
4. `output-text › sanitises <svg onload>`: the policy strips `onload`; the test also fails because `<svg>` remains, and the tools need SVG.
5. `output-text › sanitises <div style="background:url(…)">`: the policy keeps style attributes, which the legacy tools need; the CSP's img-src blocks the outside fetch.

A sixth failure (`<form action=…>` survived) was a real gap: the policy now also removes form, object and embed.
