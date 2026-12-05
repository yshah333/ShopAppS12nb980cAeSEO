# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Shopify
    Admin[Shopify Admin iframe + App Bridge]
    API[GraphQL Admin API 2026-10]
    WH[Webhooks]
  end
  subgraph Web["Web app (React Router, Node)"]
    UI[Routes + component library]
    Svc[Services: reports, crawl commands, status]
    Guard[Write guard + Admin API adapter]
  end
  subgraph Worker["Worker (BullMQ)"]
    Engine[Crawl engine]
    Rules[Rules + scoring]
    Render[Headless Chromium sampler]
  end
  PG[(PostgreSQL)]
  RD[(Redis)]
  Store[Public storefront]

  Admin -->|session token| UI --> Svc --> PG
  Svc -->|enqueue| RD --> Engine
  Guard --> API
  WH --> Web
  Engine -->|SSRF-safe fetch| Store
  Render -->|intercepted requests| Store
  Engine --> Rules --> PG
```

- **Web** (`app/`): React Router app from Shopify's official template. Loaders/actions call tenant-scoped services. Every Shopify call goes through `lib/admin-api.server.ts`, which rejects mutations unless `lib/write-guard.server.ts` allows them for the shop's operating mode.
- **Worker** (`worker/index.ts`): consumes the `crawl` queue. One job = one crawl run. Progress is written to PostgreSQL, so the UI never depends on queue internals.
- **Crawler** (`app/crawler/`): framework-free modules (pure functions where possible) — `url`, `safe-fetch`, `robots`, `sitemap`, `extract`, `rules/*`, `scoring`, `renderer`, `engine`.

## Crawl lifecycle
1. `POST /app/actions intent=start` → validate URL and origin policy → create `crawl_run` + `job` in one transaction (partial unique index allows one active run per site) → enqueue → 202 with run ID.
2. Worker takes a Redis lock per run, re-queues any `FETCHING` rows (crash recovery).
3. **Preflight**: robots.txt, AI crawler access matrix, discovery files, sitemap recursion, seeds (homepage + sitemap URLs prioritized round-robin per template so limited crawls cover all templates).
4. **Crawl loop**: lease a batch (`UPDATE … FOR UPDATE SKIP LOCKED`), robots check, rate-limited fetch, extraction, page rules, snapshot + link edges, enqueue internal links. Cancellation checked every batch.
5. **Link verification**: derive outcomes from crawled pages; HEAD/GET uncrawled internal targets, canonical targets and up to N external links.
6. **Finalize**: cross-page rules, page/template/store scores, issue upsert by fingerprint, open → resolved only for rules re-evaluated as pass on the same URL, site facts (theme).

## Key decisions
See `DECISION_LOG.md`. Highlights: Drizzle instead of Prisma; custom component library + App Bridge instead of Polaris web components for page content; DB-backed frontier; dev standalone mode.

## Data model
See `DATABASE_SCHEMA.md`.

## Module boundaries for later milestones
- `app/services/` gains `changesets.server.ts` (M3) — the only place that will call Shopify mutations, always via the write guard with an approved change set.
- `app/integrations/<provider>/` (M3+) — one adapter per external provider with its own quota and cost ledger.
- Theme app extension in `extensions/` (M2) for storefront output, with duplicate detection before enabling.
