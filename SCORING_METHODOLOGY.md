# Scoring methodology — scoring-v1.1

*v1.1 (2026-12-05): canonicalized duplicates (e.g. `/collections/x/products/y` → `/products/y`) are represented by their canonical page and not scored; tag-filter pages count as "other". Deltas are shown only between audits with the same scoring version.*

Proprietary diagnostic scores. **Not** Google or AI-platform ranking scores. Code: `app/crawler/scoring.ts`. Rules: `app/crawler/rules/registry.ts` (`rules-2026.12.0`).

## Which URLs are scored
Only HTML pages that returned **2xx without a redirect** and are not canonicalized to another URL. Redirects, 4xx/5xx, fetch failures and robots-blocked URLs are recorded with issues but **never scored as 0**. Unaudited pages are shown as "not measured".

## Check results
Each rule evaluated on a page returns `pass` (1), `fail` (0), `partial` (fraction 0–1, e.g. share of images with alt) or `na` (not applicable → excluded from the denominator).

Severity weights: **critical 10 · warning 5 · notice 2**.

## Page scores
- **Technical** = Σ(w·s)/Σ(w) over applicable checks in categories technical, indexability, international, links.
- **On-page** = same over on-page, social, images, structured data.
- **GEO readiness** = weighted mean of measured dimensions — **access 25%, indexability 20%, entity facts 25%, answer content 20%, evidence consistency 10%** (spec 11.04). Each dimension = Σ(w·s)/Σ(w) of its checks. Dimensions with no applicable check are excluded and reported as not measured.
- **Overall** = technical 40% + on-page 35% + GEO 25%, renormalized over available groups.

Cross-page rules (duplicates, broken links, orphans, canonical targets, hreflang return links) are attached to the affected pages before scoring, so they count in those pages' scores.

## Template and store scores
- **Template score** = mean of page scores in the template group (homepage, products, collections, pages & blog, other).
- **Store score** = Σ(Wt·Tt)/Σ(Wt) over templates with at least one scored page — **home 20, products 35, collections 25, pages & blog 15, other 5**.
- Single-URL rechecks update issues but do not create store scores.

## Grades
≥ 90 Good · 70–89 Needs work · < 70 Poor · null = Not measured. Grades are always shown as text, not colour alone.

## Versioning
Any change to weights, applicability or rule logic bumps `SCORING_VERSION` or the rule version. Each score snapshot stores the version so historical comparisons stay meaningful.

## Known characteristic (review before v2)
Because the store score averages pages, a defect on one page out of many moves the store score very little even when it is critical. Options for v2: cap the grade while critical issues are open, or add a site-level coverage factor. Discuss before changing.
