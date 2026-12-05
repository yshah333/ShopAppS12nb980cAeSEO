# WeFlowers live audit — 2026-12-05 (read-only)

Run `300177b6-6499-4059-aed0-1c49fd80583b` · rules-2026.12.2 · scoring-v1.1 · https://www.weflowers.com · 409 URLs fetched (complete: no URL left unfetched by the limit), 0 failed · theme **District 3.10.2** · crawled from the development sandbox through its egress proxy (external links not checked; third-party scripts blocked during rendering).

## Scores
Overall 95.1 · Technical 99.6 · On-page 87.3 · GEO 98.9 (262 pages scored; 145 collection-scoped product URLs correctly canonicalized and not scored separately).

## Findings (evidence in the app / CSV)
- **No critical issues.**
- **Live test product**: `/products/test` ("TEST – We Flowers") is published, indexable and in the sitemap.
- **Duplicate product titles**: `bouquet-of-mixed-flowers`, `-1`, `-2`, `-4` share one title; four Christmas products share "christmas rose arrangement & chocolate | dubai delivery".
- **Tag-filter pages**: 91 of 92 `/collections/<handle>/<tag>` pages are indexable; 47 duplicate-content clusters; titles get "– Tagged …" appended.
- **Titles**: 218 outside 15–65 chars; theme appends "– We Flowers" to titles that already contain the brand ("…I WE FLOWERS I Always Lovely – We Flowers").
- **Orphans (12)**: incl. `/pages/faq`, `/pages/delivery-information`, `/products/test` — in the sitemap but not linked from any crawled page.
- **Missing meta description**: `/pages/faq`, `/pages/delivery-information`, `/blogs/news`. Missing H1: `/pages/delivery-information`.
- **Blog articles**: two H1s ("News" + title) and one image without alt each.
- **Theme-wide notices**: heading jumps (H1 → H4 "You may also like"), no BreadcrumbList on products/collections (153), images without width/height (88), duplicated meta descriptions (190).
- **GEO**: search and AI-retrieval crawlers allowed; training crawlers (GPTBot, ClaudeBot, Google-Extended, Applebot-Extended, CCBot, Meta) blocked via Cloudflare-managed robots.txt with `Content-Signal: ai-train=no`; `/llms.txt`, `/llms-full.txt`, `/agents.md` present (Shopify agentic discovery sitemap); Product schema complete; Organization schema lacks contact details.

## Crawler fixes made because of this run
Static files and `/cdn/` links were being crawled as pages; Cloudflare email-protection links (`/cdn-cgi/`) produced false broken-link criticals; policy links on `/pages/` were not recognised; noscript markup leaked into anchors; links to collection-scoped product URLs were not counted toward the canonical page (false orphans); canonicalized duplicates were double-reported; tag pages skewed the collection template. All fixed with tests.
