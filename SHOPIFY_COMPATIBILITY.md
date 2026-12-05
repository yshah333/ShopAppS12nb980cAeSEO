# Shopify compatibility

## API
- Admin GraphQL API **2026-10** (latest stable, verified against shopify.dev/docs/api/usage/versioning on 2026-12-04). Supported: 2026-01, 2026-04, 2026-07. Release candidate: 2027-01.
- Pinned in `app/lib/api-version.ts` and `shopify.app.toml` (`[webhooks] api_version`). The app refuses to start if the installed library does not support the configured version.
- No REST Admin API usage.
- Queries used (fields checked against the 2026-10 schema): `shop { name myshopifyDomain ianaTimezone currencyCode plan { publicDisplayName partnerDevelopment shopifyPlus } primaryDomain { url host } }`, `currentAppInstallation { accessScopes { handle } }`, `webPresences { nodes { domain { host url } rootUrls { locale url } } }` (requires `read_markets`), `productsCount(query, limit)` (requires `read_products`).

## Storefront compatibility (audit)
The crawler reads public HTML, so it is theme-agnostic: it does not rely on theme-specific selectors except well-known conventions (`main`/`#MainContent`, `Shopify.theme`), with fallbacks.

## Compatibility matrix

| Environment | API | Theme | Plan | Feature | Result | Notes |
|---|---|---|---|---|---|---|
| Local fixture store (Dawn-like markup) | n/a | Dawn 15.2 (simulated) | n/a | Crawler, rules, scoring, GEO | ✅ Tested (16 acceptance tests) | Test data only |
| Standalone dev mode (Chromium) | n/a | — | — | UI at 1920/1440/1280/1024/768/390 px | ✅ Tested (12 e2e) | |
| Development store, embedded | 2026-10 | Dawn / Horizon | Dev | Install, auth, probe, webhooks | ⏳ Not yet tested | Needs Partner app link |
| Live store (www.weflowers.com) | n/a (public crawl) | District 3.10.2 | — | Read-only audit, 409 URLs | ✅ Tested 2026-12-05 | Cloudflare in front; Shopify agentic discovery files present |
| Vintage theme, Markets, multilingual, Plus, headless | — | — | — | — | ⏳ Not tested | Do not claim support until tested |

Untested environments are **not** claimed as supported.
