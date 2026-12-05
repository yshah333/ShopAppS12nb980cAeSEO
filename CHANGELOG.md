# Changelog

## 0.1.0 — 2026-12-05 — Milestone 1
- Scaffolded from Shopify's official React Router app template (API 2026-10).
- PostgreSQL via Drizzle ORM with SQL migrations; encrypted Shopify session storage.
- BullMQ worker with durable crawl frontier, cancel/resume and crash recovery.
- Read-only crawler, 55 rules, scoring v1, fingerprinted issue lifecycle.
- GEO readiness: AI crawler access matrix, discovery files, entity and answer checks.
- UI: dashboard, audit, issues, pages, GEO readiness, history, settings & live status.
- Privacy and uninstall webhooks; least-privilege scopes (`read_products`, `read_markets`).
- Unit, integration (spec acceptance 02.05) and Playwright browser tests; CI and Docker.
