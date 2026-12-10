# Changelog

## 0.1.3 — 2026-12-10 — name and install path
- App renamed **Obzarve SEO & AI Visibility** (UI brand, default config, config script).
- Install guide moved to the Obzarve Partner organization with custom distribution, IP allowlist (Railway static IPs) and install link; Codespace setup installs Shopify CLI first.

## 0.1.2 — 2026-12-05 — hosting & install path
- `/healthz` probe; Railway configs (web + worker); fixed Dockerfile (Chromium matched to playwright-core).
- GitHub Codespaces dev container (Node 22, PostgreSQL, Redis, Chromium, Shopify CLI).
- `scripts/shopify-config.mjs` writes the hosted Shopify app config; `docs/SETUP_WEFLOWERS.md` browser-only install guide.

## 0.1.1 — 2026-12-05 — first live audit (WeFlowers)
- Live-audit fixes: skip static files, `/cdn/` and `/cdn-cgi/` URLs; recognise shipping/returns links on `/pages/`; strip `<noscript>` from anchors; count links to canonicalized duplicates toward the canonical page; report canonicalized duplicates once (technical/indexability only, not scored); classify `/collections/<handle>/<tag>` as tag-filter pages (own type, lower crawl priority).
- Issues not re-evaluated by the latest full audit are shown as "Not re-checked" instead of current findings (spec 02.04).
- Score deltas only compare audits with the same scoring version.
- Development-only `CRAWLER_USE_HTTPS_PROXY` for restricted sandboxes (refused in production).
- Rules `rules-2026.12.2`, scoring `scoring-v1.1`.

## 0.1.0 — 2026-12-05 — Milestone 1
- Scaffolded from Shopify's official React Router app template (API 2026-10).
- PostgreSQL via Drizzle ORM with SQL migrations; encrypted Shopify session storage.
- BullMQ worker with durable crawl frontier, cancel/resume and crash recovery.
- Read-only crawler, 55 rules, scoring v1, fingerprinted issue lifecycle.
- GEO readiness: AI crawler access matrix, discovery files, entity and answer checks.
- UI: dashboard, audit, issues, pages, GEO readiness, history, settings & live status.
- Privacy and uninstall webhooks; least-privilege scopes (`read_products`, `read_markets`).
- Unit, integration (spec acceptance 02.05) and Playwright browser tests; CI and Docker.
