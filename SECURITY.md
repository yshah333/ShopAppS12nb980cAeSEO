# Security

| Area | Implementation | Code |
|---|---|---|
| Authentication | Shopify session tokens via the official React Router package; expiring offline tokens with refresh | `app/shopify.server.ts` |
| Token storage | Access + refresh tokens encrypted with AES-256-GCM before storage; decrypted only server-side; `ENCRYPTION_KEY` required in production | `lib/encrypted-session-storage.server.ts`, `lib/crypto.server.ts` |
| Tenant isolation | Every loader/action resolves the shop server-side (`requireShop`) and every query filters by `shop_id` | `lib/shop-context.server.ts`, `services/*` |
| Write protection | Admin API adapter rejects any GraphQL mutation unless the operating mode and an approved change set allow it; default `AUDIT_ONLY` | `lib/write-guard.server.ts`, `lib/admin-api.server.ts` |
| Scopes | `read_products`, `read_markets` only; no customer/order data | `shopify.app.toml` |
| SSRF | http(s) only, ports 80/443, block list for private/loopback/link-local/reserved/metadata ranges (IPv4, IPv6, IPv4-mapped), DNS validated inside the socket connect (anti-rebinding), every redirect re-validated, body and decompression capped, timeouts | `crawler/safe-fetch.ts` |
| Headless browser | Every request intercepted and checked against the same policy; images/media/fonts blocked | `crawler/renderer.ts` |
| Crawl scope | robots.txt respected; cart, checkout, account, search, app proxies and faceted URLs never fetched; production audits limited to the shop's verified domains | `crawler/url.ts`, `services/crawl.server.ts` |
| Webhooks | HMAC verified by the library on the raw body; event-ID dedupe | `routes/webhooks.*`, `lib/webhooks.server.ts` |
| Privacy | `customers/data_request`, `customers/redact` (no customer data stored), `shop/redact` (cascade delete), uninstall cancels jobs and deletes sessions | `routes/webhooks.*` |
| Output safety | React escaping; no `dangerouslySetInnerHTML`; JSON-LD shown as text; CSV export neutralises formula injection | `lib/csv.ts` |
| Dev-only switches | `DEV_STANDALONE` and `CRAWLER_ALLOW_PRIVATE_HOSTS` refused when `NODE_ENV=production` | `lib/env.server.ts` |
| Logs | Structured, no tokens or page bodies | `worker/index.ts` |

**Pending:** cross-tenant ID-substitution tests, rate limiting on the command endpoint, correlation IDs, key rotation procedure, dependency audit in CI.

Report vulnerabilities privately to the maintainer.
