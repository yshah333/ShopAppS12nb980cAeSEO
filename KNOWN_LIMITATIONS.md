# Known limitations (Milestone 1)

## Not verified in this build environment
- **Live Shopify install**: auth, capability probe and webhooks follow the official template and library but have not been exercised against a real store yet.
- **Live storefronts**: WeFlowers (www.weflowers.com) was audited on 2026-12-05 from the development sandbox through its egress proxy, after the domain was allowed. From there, external links cannot be checked, third-party scripts are blocked during rendering, and timings reflect the proxy, not real users. Other domains are not reachable from the sandbox.
- **AI crawler registry**: compiled from vendor documentation URLs, not re-verified live for this release (flagged in the UI).
- **Inter font / Polaris CDN** were unreachable in the sandbox; screenshots use the system font fallback.

## Product limitations
- Audits read the public storefront only; catalog/navigation seeding via Admin API arrives in M2.
- No incremental or scheduled crawls yet; no per-shop crawl quotas beyond the 5,000-URL cap.
- External links: up to 100 checked per audit with HEAD (GET fallback); timeouts are "uncertain" and not counted.
- TTFB is a single sample from the crawler's location — not field data. Core Web Vitals need PageSpeed/CrUX (M3).
- Rendered-DOM sampling covers the first page of each template plus likely JS-dependent pages (default budget 12).
- Shopify storefronts may rate-limit or challenge crawlers; the crawler honours Retry-After and never spoofs user agents or bypasses protections.
- Duplicate content detection is exact-hash only (no near-duplicates yet).
- Not yet implemented modules (keywords, analytics, AI content, AI visibility, editing, billing) are not shown in navigation; the dashboard shows their data sources as "not connected".

## Platform restrictions (Shopify)
- robots.txt is editable only through the theme's `robots.txt.liquid`; theme file writes from public apps require Shopify approval → planned as guided recommendations.
- Root files such as `/llms.txt` cannot be created arbitrarily on Shopify; the app inspects them and will not create misleading redirects.
- Google's Indexing API is not used for products (unsupported page type).
