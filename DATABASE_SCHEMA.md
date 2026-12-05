# Database schema

PostgreSQL, managed with Drizzle ORM. Source of truth: `app/db/schema.ts`. Migrations: `drizzle/*.sql` (generate with `npm run db:generate`, apply with `npm run setup`).

**Tenancy:** every merchant-owned table has `shop_id`; services always filter by the authenticated shop. Deleting a `shop` row cascades to all of its data (used by `shop/redact`).

```mermaid
erDiagram
  shop ||--o{ site : has
  shop ||--o{ crawl_run : has
  shop ||--o{ issue : has
  shop ||--o{ job : has
  shop ||--o{ audit_log : has
  site ||--o{ crawl_run : audited_by
  site ||--o{ issue : has
  crawl_run ||--o{ crawl_url : frontier
  crawl_run ||--o{ page_snapshot : produces
  crawl_run ||--o{ link_edge : produces
  crawl_run ||--o{ score_snapshot : produces
  crawl_run ||--o{ run_issue : found
  issue ||--o{ run_issue : seen_in
  crawl_url ||--o| page_snapshot : evidence
```

| Table | Purpose | Key constraints |
|---|---|---|
| `session` | Shopify sessions (tokens encrypted) | `shop` index |
| `shop` | Tenant, operating mode (default `AUDIT_ONLY`), capabilities | unique `domain` |
| `site` | Storefront origin + verification (`SHOPIFY_DOMAIN`, `UNVERIFIED_PUBLIC`, `DEV_FIXTURE`), detected theme | unique (`shop_id`, `origin`) |
| `crawl_run` | Config, status, phase, counters, preflight evidence | partial unique: one active run per site |
| `crawl_url` | Frontier: normalized URL, page type, locale, depth, priority, state, skip reason | unique (`run_id`, `normalized_url`) |
| `page_snapshot` | Bounded extraction, checks, scores with denominators | unique `url_id` |
| `link_edge` | Source → target, anchor, rel, navigational, verified outcome | unique (`run_id`, `source_url_id`, `target_url`) |
| `issue` | Fingerprinted finding with evidence and lifecycle | unique (`shop_id`, `fingerprint`) |
| `run_issue` | Which run saw which issue | PK (`run_id`, `issue_id`) |
| `score_snapshot` | Store and template scores per run + scoring version | unique (`run_id`, `scope`) |
| `job` | Merchant-visible job records | unique (`shop_id`, `idempotency_key`) |
| `audit_log` | Immutable actor/action log | (`shop_id`, `created_at`) |
| `webhook_event` | Webhook dedupe by event ID | PK `id` |

**Retention (pending M2):** snapshots and link edges older than the configured window will be deleted per shop; issues and score history are kept until uninstall + `shop/redact`.
