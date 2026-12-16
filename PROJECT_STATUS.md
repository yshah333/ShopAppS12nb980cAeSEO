# Project status

**Current phase:** Milestone 1 complete (Phase 0 foundation + crawler, audit, page-level SEO/GEO scoring).
**Last verified build:** 2026-12-05 — typecheck, lint, 81 unit/integration tests, 12 browser e2e tests, production build all passing (see `TEST_RESULTS.md`).

## Completed (verified)
- Official Shopify React Router template, API 2026-10, encrypted session storage (Drizzle + PostgreSQL).
- Read-only capability probe (shop, Markets web presences, product count) with per-capability degradation.
- Server-enforced operating mode (audit-only default) with mutation guard in the Admin API adapter.
- Crawler: SSRF-safe fetch, robots.txt, sitemaps, link graph, redirects, canonicals, indexability, hreflang, structured data, images, broken links, soft 404, orphans, duplicates, rendered-DOM sampling.
- GEO: AI crawler registry and access matrix, discovery files, entity/answer/evidence checks.
- 55 versioned rules (46 page-level, 9 cross-page); scoring v1 per page/template/store with denominators.
- Issue lifecycle with fingerprints; ignore/reopen; single-URL recheck; CSV export.
- BullMQ worker, DB frontier with leasing, cancel/resume, crash recovery, heartbeat.
- UI: dashboard, audit, issue type, issue evidence, run detail, history, pages, page report, GEO, settings (status, store & safety, methodology). Desktop + mobile verified.
- Privacy/uninstall webhooks with event dedupe; least-privilege scopes.

## Partially complete
See *Partial* rows in `REQUIREMENTS_TRACEABILITY.md` (e.g. catalog seeding, incremental/scheduled crawls, near-duplicates, x-default, retention jobs).

## Not verified yet (needs your accounts)
- Embedded install on a real store. Hosting is live on Railway (`/healthz` OK, DB up, 2026-12-05). Install path decided 2026-12-10: app **Obzil** in the Obzarve Partner organization, custom distribution to WeFlowers, IP allowlist on Railway static IPs (`docs/SETUP_WEFLOWERS.md`).
- ~~Live audit of WeFlowers~~ — done 2026-12-05 (see `docs/audits/weflowers-2026-12-05.md`); led to seven crawler fixes.

## Pending (next milestones)
- **M1.5 AI assistant access (read-only):** MCP endpoint so Claude, ChatGPT and coding tools can read a store's scores, issues, page reports and GEO readiness and start an audit; Shopify sign-in + per-store consent, revocable tokens, rate limits. No write tools until M3 change sets (`REQUIREMENTS_TRACEABILITY.md` X01).
- **M2 Core SEO completion:** catalog sync (bulk ops + webhooks), scheduled/incremental crawls, theme app extension skeleton, schema generation preview, conflict manager, x-default + loops, near-duplicates, retention jobs, cross-tenant tests.
- **M3 Editing & integrations:** change sets (draft → approve → backup → write → verify → rollback), metadata/bulk editor, redirects, images, GSC/GA4/PSI connections, preview-and-approval mode.
- **M4 GEO/AEO content:** AI provider abstraction, governed metadata/FAQ generation with fact references.
- **M5 AI visibility:** prompt library, API-sampled runs, mention/citation extraction, metrics with sample sizes.
- **M6 Commercial readiness:** billing/entitlements, quotas and cost ledger, load tests, App Store review checklist.

## Known bugs
None open. See `KNOWN_LIMITATIONS.md` for limitations.

## Next implementation tasks
1. Create the app in the Obzarve Partner org, add the IP allowlist (Railway Pro static IPs), install on WeFlowers via custom distribution link; verify auth and capability probe.
2. Review the WeFlowers findings with the merchant; decide on tag-page indexing and the store-score aggregation question.
3. Build M1.5 read-only AI assistant access (MCP).
4. Start M2 with catalog sync (bulk operation + product/collection webhooks).
