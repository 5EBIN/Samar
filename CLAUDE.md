# Samar — project rules for Claude Code

- This is **Samar**, an open-source (AGPL-3.0-only since 2026-12-21; Apache-2.0 before) no-upload browser tools site. Spec: `HANDOFF.md`.
- It is a **separate project** from Orchide: separate folder, repo and GitHub. Never import, copy or reference Orchide code, files, secrets or rules.
- Repository: https://github.com/5EBIN/Samar (formerly LocalKIt). Controller: Sebin Shaiju. Contact: orchideai.team@gmail.com. Saved-data names and vendor paths still say localkit on purpose, so users keep what they saved.
- It is deployed on a subdomain of Orchide's domain: **https://samar.orchideai.com** (own Vercel project). The site URL comes from `lib/site-url.mjs`: `NEXT_PUBLIC_SITE_URL`, with https://samar.orchideai.com as the fallback, and never localhost or *.vercel.app in a Vercel build (Sebin, 2026-12-28). Use `SITE_URL` from `lib/site.ts`; don't write the address anywhere else.
- The only Orchide touchpoints: footer "Built by the Orchide team" and the Orchide Lite link in the landing page generator.
- Everything is public. No secrets exist or are needed (static export).
