# Requirements traceability

Source: *Shopify SEO & GEO app — Functional and technical requirements specification v1.0 (01 Dec 2026)*, plus the master development prompt.
Updated: 2026-12-05 · Milestone 1.

**Statuses** (from the prompt §13): Not started · In progress · Implemented · Tested · Blocked by external dependency · Unsupported by Shopify · Requires merchant configuration. "Partial" means a part is Tested/Implemented and the remainder is listed under *Gaps*. Nothing simulated is marked Implemented.

Test references: `U:` unit (`test/unit`), `I:` integration acceptance (`test/integration/crawl.test.ts`), `E:` browser e2e (`test/e2e/app.spec.ts`).

## 02 Crawl engine & audit

| ID | P | Status | Implementation | Tests | Gaps |
|---|---|---|---|---|---|
| C01 URL discovery | P0 | Partial (Tested) | `crawler/engine.ts` preflight (robots sitemaps, `/sitemap.xml` index recursion), link discovery; `crawler/url.ts` normalization keeps locales/variants | U: url · I: full crawl | Seeding from Shopify catalog + navigation via Admin API (M2) |
| C02 Crawl scheduler | P0 | Partial (Tested) | Full + single-URL runs, URL/depth limits, concurrency, rate limit, 429/503 Retry-After, cancel/resume | I: cancel/resume, recheck | Incremental and scheduled crawls (M2) |
| C03 HTTP diagnostics | P0 | Partial (Tested) | `safe-fetch.ts`: status, redirect chain, final URL, content type, TTFB, mixed content; 4xx/5xx and soft-404 flags | I: 404, loop, chain, soft 404 | TLS certificate evidence |
| C04 HTML extraction | P0 | Tested | `extract.ts` (title, description, headings, robots, canonical, links, images, social, JSON-LD); `renderer.ts` rendered-DOM comparison | U: extract · I: JS-only content | — |
| C05 Link graph | P1 | Partial (Tested) | `link_edge` (source/target/anchor/rel/navigational), orphan candidates vs sitemap, broken internal paths, depth stored | I: orphan, broken links | Dead-end detection, click-depth report |
| C06 Duplicate clusters | P1 | Partial (Tested) | Exact main-content hash and title/description duplicates, grouped by canonical (variants excluded) | I: duplicate title | Near-duplicate similarity |
| C07 Crawl evidence | P0 | Tested | `issue` rows: rule ID+version, severity, URL, observed/expected, timestamps, remediation; fingerprint dedupe | I: re-run no duplicates | — |
| C08 Scoring | P0 | Partial (Tested) | `scoring.ts` v1, denominators, template segmentation, last scan | U: scoring · I: scores | Market segmentation |
| C09 Safety | P0 | Tested | robots respected; SSRF guard (connect-time DNS check, redirects re-validated, size/time caps); cart/checkout/account excluded | U: security · I: robots-blocked URL | Authorized crawler access (merchant allowlisting) |

## 03 On-page SEO & bulk editing (Milestone 3)

| ID | P | Status | Notes |
|---|---|---|---|
| O01 Resource grid | P0 | Not started | Page explorer exists for crawled URLs; Shopify resource grid needs catalog sync |
| O02 Metadata | P0 | Partial (Tested) | Detection of empty / repeated / long / short titles and descriptions (rules ONP-*). Editing not started |
| O03 Templates | P0 | Not started | |
| O04 Bulk operations | P0 | Not started | CSV export of issues exists (formula-injection safe) |
| O05 SERP preview | P1 | Not started | |
| O06 Heading audit | P0 | Tested | Missing/multiple H1, skipped levels; suggestions only |
| O07 Social metadata | P1 | Partial | Missing og:title/description/image/url detected; conflicts not |
| O08 Content assessment | P1 | Not started | |
| O09 URL handle editing | P0 | Not started | |

## 04 Indexing, canonicals & discovery

| ID | P | Status | Implementation / notes |
|---|---|---|---|
| I01 Robots audit | P0 | Tested | `robots.ts` RFC 9309 groups, longest match, wildcards, `$`; Googlebot + AI crawler simulation |
| I02 Robots editor | P1 | Not started | Shopify only allows robots.txt changes via `robots.txt.liquid` in the theme; theme writes need approval — planned as guided recommendations |
| I03 Canonical audit | P0 | Partial (Tested) | Missing, multiple, non-200/redirect/noindex targets. Gaps: loops, cross-market review |
| I04 Indexability | P0 | Tested | Classification eligible / noindex / robots_blocked / redirect / http_error / alternate_canonical / unknown (crawler-inferred, kept separate from Google status). Publication state needs catalog sync |
| I05 Visibility controls | P0 | Not started | Needs write scopes (M3) |
| I06 XML sitemap | P0 | Partial (Tested) | Index recursion, non-canonical / robots-blocked / noindex sitemap URLs. Gaps: missing eligible URLs vs catalog, GSC submission |
| I07 HTML sitemap | P1 | Not started | |
| I08 IndexNow | P1 | Not started | |
| I09 Google status | P0 | Blocked by external dependency | Needs Google Search Console OAuth (M3) |
| I10 International SEO | P1 | Partial (Tested) | hreflang validity, self-reference, return links. Gaps: x-default rule, localized sitemap coverage |

## 05 Structured data & rich results

| ID | P | Status | Notes |
|---|---|---|---|
| D01 Schema inventory | P0 | Partial (Tested) | JSON-LD graphs, microdata/RDFa detection, malformed blocks. Gap: `@id` mapping |
| D02 Product & offers | P0 | Partial (Tested) | Audit of Product/ProductGroup fields incl. variants, GTIN/MPN/SKU, price/currency/availability. Generation (M2) |
| D03 Commerce policies | P1 | Not started | |
| D04 Reviews | P1 | Not started | Ratings are never fabricated |
| D05 Entity data | P0 | Partial | Organization presence + completeness (GEO-ENTITY-ORG) |
| D06 Navigation | P0 | Partial | BreadcrumbList / WebSite presence |
| D07 Editorial | P1 | Partial | Article/BlogPosting presence |
| D08 Loyalty | P2 | Not started | |
| D09 Validation | P0 | Partial (Tested) | Required/recommended Product checks; JSON-LD price vs page price metadata |
| D10 Conflict manager | P0 | Partial (Tested) | Competing Product nodes detected; consent/replace workflow (M2) |

## 06 Images & media (Milestone 3)

| ID | P | Status | Notes |
|---|---|---|---|
| M01 Image inventory | P0 | Partial | Page image references from crawl (bounded). Shopify media inventory needs `read_files` + sync |
| M02 Compression | P0 | Not started | |
| M03 Resizing | P1 | Not started | |
| M04 Formats | P1 | Not started | |
| M05 Alternative text | P0 | Partial (Tested) | Missing vs decorative empty alt; generation not started |
| M06 Filenames | P1 | Not started | |
| M07 Backups | P0 | Not started | |
| M08 Automation | P1 | Not started | |
| M09 Media audits | P1 | Partial | Missing width/height, lazy-loaded first image (heuristic) |

## 07 Speed & Core Web Vitals (Milestone 3)

W01–W10: **Not started.** The crawler records a single TTFB sample (labelled as such); PSI/CrUX integration is required for W01/W02 and is shown as "not connected" in the UI.

## 08 Links, redirects & authority

| ID | P | Status | Notes |
|---|---|---|---|
| L01 Broken links | P0 | Tested | Internal + external, source page + anchor; 4xx/5xx broken, timeouts "uncertain" and not counted, robots-blocked marked blocked |
| L02 Redirect manager | P0 | Not started | Needs `write_online_store_navigation` (M3); loop/chain detection already exists for audits |
| L03 404 monitoring | P1 | Not started | |
| L04 Auto redirect | P1 | Not started | |
| L05 Handle events | P1 | Not started | |
| L06 Internal links | P1 | Not started | |
| L07 Link equity | P1 | Partial | Orphan candidates and inbound link counts per crawl |
| L08 Backlink intelligence | P2 | Not started | |
| L09 Local SEO | P2 | Not started | |

## 09 Keyword research & content AI (Milestone 4)

K01–K09: **Not started.** Keyword volumes/difficulty require a licensed provider; nothing is estimated or invented.

## 10 Analytics, integrations & operations

| ID | P | Status | Notes |
|---|---|---|---|
| R01 GSC integration | P0 | Blocked by external dependency | Needs Google OAuth client (M3) |
| R02 Trends | P1 | Partial | Store score history across audits; GSC trends pending |
| R03 GA4 | P1 | Not started | |
| R04 Reporting | P1 | Partial | Dashboard + CSV export; PDF/email/alerts pending |
| R05 Verification | P1 | Not started | |
| R06 Automation | P1 | Not started | |
| R07 Integrations | P1 | Not started | |
| R08 Assistant interface | P2 | Not started | |
| R09 Admin operations | P0 | Partial | Job status, per-store settings, activity log, live system status, tenant isolation, shop data deletion. Gaps: quotas, merchant export, roles |

## 11 AI readiness & answer optimization

| ID | P | Status | Notes |
|---|---|---|---|
| G01 Discovery endpoints | P0 | Tested | `/llms.txt`, `/llms-full.txt`, `/agents.md`: status, content type, HTML-served detection, links; informational, not scored |
| G02 Crawler policies | P0 | Partial (Tested) | Versioned registry (search / retrieval / user-directed / training) with sources; per-token evaluation. Registry not yet live re-verified |
| G03 Access audit | P0 | Partial (Tested) | robots restrictions, HTTP errors, password gate. Gap: bot-blocking behaviour detection (without spoofing) |
| G04 Entity consistency | P0 | Partial | Schema completeness for product/brand; cross-source comparison (catalog vs HTML vs schema) needs catalog sync |
| G05 Answer readiness | P1 | Partial | Policy links, product description, server-rendered content |
| G06 Evidence quality | P1 | Partial (Tested) | Price/currency mismatch |
| G07 File customization | P1 | Not started | Shopify controls root files; no arbitrary root injection promised |
| G08 AI readiness score | P1 | Tested | Weighted dimensions per 11.04, coverage reported, "not a ranking metric" stated in UI |
| G09 Recommendations | P1 | Partial | Rule-based recommendations with evidence and recheck; catalog-cited suggestions pending |

## 12 Actual AI visibility & commerce (Milestone 5)

V01–V09: **Not started.** Will use authorized APIs / licensed providers only and label API samples as not equivalent to consumer interfaces.

## 13 Platform architecture & API contracts

| ID | P | Status | Notes |
|---|---|---|---|
| A01 Authentication | P0 | Implemented (not yet verified on a live store) | Template session-token auth, expiring offline tokens, tokens AES-256-GCM encrypted at rest, never sent to the browser |
| A02 API adapter | P0 | Partial (Tested) | Version pinned in one place; mutation guard; THROTTLED backoff with jitter; per-capability probes. Bulk operations pending |
| A03 Scopes | P0 | Implemented | `read_products`, `read_markets` only (verified field-level against 2026-10 schema) |
| A04 Synchronization | P0 | Partial | Webhook HMAC via library, event-ID dedupe. Bulk import + resource webhooks pending (M2) |
| A05 Extension lifecycle | P0 | Not started | No theme app extension until storefront output exists (M2) |
| A06 Job service | P0 | Partial (Tested) | BullMQ, leased frontier (`SKIP LOCKED`), per-run Redis lock, idempotency keys, backoff, cancel, per-URL state, crash recovery. Gaps: per-shop concurrency budgets, DLQ UI |
| A07 Billing & quotas | P0 | Not started | Crawl size is capped server-side (5,000 URLs) |
| A08 Provider adapters | P1 | Not started | |

## 14 Data model & service interfaces

| ID | P | Status | Notes |
|---|---|---|---|
| B01 Tenant data | P0 | Partial | `shop` + session; every table has `shop_id`. IntegrationCredential table arrives with integrations |
| B02 Crawl data | P0 | Tested | `crawl_run`, `crawl_url`, `page_snapshot`, `link_edge`, `issue`, `run_issue`, `score_snapshot` |
| B03 Mutation data | P0 | Not started | M3 |
| B04 Measurement data | P1 | Not started | M3/M5 |
| B05 Service endpoints | P0 | Partial | Authenticated command endpoint (`/app/actions`, 202 + run ID), paginated loaders, CSV export, typed error codes. Gaps: correlation IDs, PATCH revision checks (M3) |
| B06 Change states | P0 | Not started | M3 |
| B07 Evidence & retention | P0 | Partial | Immutable audit log with actor; bounded snapshots. Retention jobs pending |

## 15 Security, reliability & quality

| ID | P | Status | Notes |
|---|---|---|---|
| N01 Tenant isolation | P0 | Partial | All reads/writes filter by authenticated shop. Cross-tenant ID-substitution test pending |
| N02 Crawler SSRF | P0 | Tested | Block list (IPv4/IPv6 incl. mapped), connect-time DNS validation, redirect re-validation, size/decompression/time caps, renderer request interception |
| N03 Privacy & uninstall | P0 | Implemented (not verified on a live store) | `app/uninstalled`, `customers/*`, `shop/redact`; jobs cancelled, sessions deleted, cascade delete |
| N04 AI safety | P0 | Not started | No AI features yet |
| N05 Reliability targets | P0 | Not started | Not benchmarked |
| N06 Observability | P0 | Partial | Structured worker logs, heartbeat, queue counts, status page |
| N07 Accessibility | P0 | Partial | Labels, keyboard focus, aria progress/status, non-colour severity, reduced motion. Automated a11y audit pending |
| N08 Testing & deployment | P0 | Partial | Unit, integration, e2e, CI, Docker. Dev-store integration tests pending |
| N09 Release gates | P0 | Partial | Crawler fixtures and metric math pass. Others belong to later modules |

## 16 Added requirements (merchant requests after the spec)

| ID | P | Status | Plan | Gaps |
|---|---|---|---|---|
| X01 AI assistant access (MCP), read-only — added 2026-12-16 | P1 | Not started | Milestone 1.5, after the WeFlowers install is verified: remote MCP endpoint on the web service; merchant signs in with Shopify and consents per store; tools: store scores, issue list/filters, page report, GEO readiness, start audit (public storefront crawl only); token list with revoke; rate limits; every call scoped to the authenticated `shopId` | Write tools only after M3 change sets (draft → approve → backup → write → verify → rollback); never on WeFlowers while audit-only. Paid-plan gating decided in M6 |
