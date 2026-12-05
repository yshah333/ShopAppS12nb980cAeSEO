# Agent instructions (read before changing code)

This repository is a Shopify embedded app (React Router template). Continue the work milestone by milestone; do not rewrite working modules.

## Before you start
1. Read `PROJECT_STATUS.md`, `REQUIREMENTS_TRACEABILITY.md`, `DECISION_LOG.md`, `KNOWN_LIMITATIONS.md`.
2. Use the **Shopify AI Toolkit** (Claude Code plugin `shopify-ai-toolkit`) or the Shopify Dev MCP for every Shopify API, scope, Liquid or extension question. Verify fields against the pinned schema version (`app/lib/api-version.ts`). Do not rely on memory.

## Non-negotiable rules
- Never fabricate metrics, scores, AI visibility results, search volumes or rankings. Unmeasured = `null`, shown as "not measured" / "not connected".
- All Shopify mutations go through `adminQuery()` → `assertWriteAllowed()` with an approved change set. Default mode is `AUDIT_ONLY`. Never bypass the guard.
- Every query filters by the authenticated `shopId`.
- Crawler fetches use `safeFetch()` only (SSRF policy). Respect robots.txt. Never spoof user agents.
- Only show navigation items for working features. No placeholder pages.
- Version rules (`RULES_VERSION`, rule `version`) and scoring (`SCORING_VERSION`) when logic changes.
- Keep `REQUIREMENTS_TRACEABILITY.md`, `PROJECT_STATUS.md`, `CHANGELOG.md` and `TEST_RESULTS.md` current.

## Commands
- `npm run check` — typecheck, lint, unit + integration tests, build (must pass before committing)
- `npm run test:e2e` — browser tests (fixture store + worker + `dev:standalone` running)
- `npm run db:generate` then `npm run setup` — schema changes

## Layout
- `app/crawler/` framework-free crawler, rules, scoring (unit-testable)
- `app/services/` tenant-scoped data access and commands
- `app/lib/` auth, env, encryption, queue, write guard, Admin API adapter
- `app/ui/` the only place for styles and UI primitives
- `app/routes/` thin loaders/actions + page composition
- `worker/` BullMQ worker; `test/` unit, integration (fixture store), e2e

## Live store safety (WeFlowers)
Audit-only. Do not modify products, collections, metadata, themes, redirects, robots.txt or images, and do not request customer/order data. Build and test write features on a development store first.
