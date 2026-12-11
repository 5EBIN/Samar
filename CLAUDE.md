# Localkit — project rules for Claude Code

- This is **Localkit**, an open-source (Apache-2.0) no-upload browser tools site. Spec: `HANDOFF.md`.
- It is a **separate project** from Orchide: separate folder, repo and GitHub. Never import, copy or reference Orchide code, files, secrets or rules.
- It is deployed on a subdomain of Orchide's domain: **https://localkit.orchideai.com** (own Vercel project). The site URL comes only from `NEXT_PUBLIC_SITE_URL`; never hard-code it.
- The only Orchide touchpoints: footer "Built by the Orchide team" and the Orchide Lite link in the landing page generator.
- Everything is public. No secrets exist or are needed (static export).
