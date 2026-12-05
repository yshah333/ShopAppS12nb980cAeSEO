# Decision log

| # | Date | Decision | Why | Trade-off / revisit |
|---|---|---|---|---|
| 1 | 2026-12-04 | Build Milestone 1 only (foundation + crawler + scoring), not all 15 modules | Prompt §18 requires controlled milestones; quality over breadth | Remaining modules scheduled M2–M6 |
| 2 | 2026-12-04 | Pin Admin API **2026-10** in `app/lib/api-version.ts` | Verified latest stable on shopify.dev (2026-01/04/07 supported, 2027-01 RC) | Upgrade quarterly |
| 3 | 2026-12-04 | **Drizzle ORM** instead of Prisma | Prisma engine binaries could not be downloaded in the build environment; Drizzle has no native engines (smaller images, works in restricted CI), SQL-transparent for `SKIP LOCKED` leasing and aggregates; official Shopify Drizzle session storage exists | Template docs mention Prisma; schema is in `app/db/schema.ts` |
| 4 | 2026-12-04 | App Bridge for admin nav/toasts/auth + **in-repo component library** for page content (spec palette) instead of Polaris web components | Polaris web components load from Shopify's CDN at runtime (not reachable for verification here); spec asks for a specific palette and dense SEO-tool layouts | "Built for Shopify" reviewers favour Polaris visuals; all primitives are in `app/ui/`, so swapping is contained |
| 5 | 2026-12-04 | **Development standalone mode** (`DEV_STANDALONE=true`) | Lets the UI and crawler be verified outside Shopify Admin and lets the merchant run a first audit before Partner setup | Refused when `NODE_ENV=production`; persistent banner |
| 6 | 2026-12-04 | Only implemented modules appear in navigation | Spec forbids placeholder pages and non-working nav items | Nav grows per milestone |
| 7 | 2026-12-04 | Crawl frontier in PostgreSQL, one BullMQ job per run | Durable resume, exact progress counters, no duplicate fetches with `SKIP LOCKED` | Per-shop fairness is coarse (one active run per site); refine with per-shop budgets in M2 |
| 8 | 2026-12-04 | Redirecting / error URLs are not scored | Avoids counting unaudited pages as zero; their defects appear as issues and on linking pages | Documented in methodology |
| 9 | 2026-12-04 | llms.txt / agents.md reported, not scored | No major AI engine has confirmed using them | Revisit if vendors publish support |
| 10 | 2026-12-04 | Training crawlers shown but not scored | Blocking training bots is a legitimate merchant choice (spec G02) | — |
| 11 | 2026-12-04 | Least-privilege scopes `read_products`, `read_markets` | Only what M1 uses (product count, market domains for origin verification) | Write scopes added with editing features and require re-consent |
| 12 | 2026-12-04 | Tokens encrypted at rest (AES-256-GCM) by wrapping the session storage | Spec requires encrypted credentials; library stores plaintext by default | `ENCRYPTION_KEY` required in production; key rotation procedure pending |
| 13 | 2026-12-04 | Render sampling = first page per template + low-text pages with scripts in main | Rendering every page is expensive; targets JS-dependent pages | Budget configurable (default 12) |
| 15 | 2026-12-05 | Dev-only crawler proxy (`CRAWLER_USE_HTTPS_PROXY`) | Lets audits run from a sandbox that only allows HTTPS via a proxy (merchant's corporate laptop could not install tools) | Address check becomes a DNS pre-check (rebinding window); refused in production |
| 16 | 2026-12-05 | Canonicalized duplicates report only technical/indexability checks and are not scored | Shopify collection-scoped product URLs duplicated every on-page finding and double-weighted products | `scoring-v1.1` |
| 17 | 2026-12-05 | "Not re-checked" view for open issues not seen in the latest full audit | Spec 02.04: never resolve without evidence, but don't count stale findings as current | No new DB state; derived from `last_seen_at` vs latest full audit start |
| 18 | 2026-12-05 | Collection tag-filter pages get their own type and low crawl priority | They are near-duplicates that consumed crawl budget and skewed the collection template | Grouped under "Other pages" in store scoring |
| 14 | 2026-12-04 | Worker runs TypeScript via `tsx` in production | Simplicity for M1 | Compile worker in M6 if startup time matters |
