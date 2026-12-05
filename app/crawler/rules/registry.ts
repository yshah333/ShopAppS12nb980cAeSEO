/**
 * Rule registry. Every check has a stable ID, a version, a severity, the score
 * group it feeds, and merchant-facing explanation + remediation (C07, C08).
 * Changing a rule's logic = bump its version (and RULES_VERSION).
 */
export const RULES_VERSION = "rules-2026.12.2";

export type Severity = "critical" | "warning" | "notice";
export type Category =
  | "technical"
  | "indexability"
  | "international"
  | "links"
  | "onpage"
  | "social"
  | "images"
  | "structured_data"
  | "geo";
export type ScoreGroup = "technical" | "onpage" | "geo";
export type GeoDimension = "access" | "indexability" | "entity" | "answer" | "evidence";

export interface RuleDef {
  id: string;
  version: number;
  title: string;
  category: Category;
  severity: Severity;
  group: ScoreGroup;
  geoDimension?: GeoDimension;
  why: string;
  fix: string;
  autoFix: "not_available" | "planned_m3";
  scope: "page" | "site";
}

const r = (d: Omit<RuleDef, "version" | "autoFix"> & Partial<Pick<RuleDef, "version" | "autoFix">>): RuleDef => ({
  version: 1,
  autoFix: "not_available",
  ...d,
});

export const RULES: RuleDef[] = [
  // ---- Technical --------------------------------------------------------
  r({ id: "TECH-HTTP-STATUS", title: "URL returns an error status", category: "technical", severity: "critical", group: "technical", scope: "page",
      why: "Search engines and AI crawlers cannot use pages that return 4xx/5xx responses; links to them waste crawl budget and frustrate shoppers.",
      fix: "Restore the resource, or redirect the URL to the most relevant live page (never blanket-redirect to the homepage), and update links pointing to it." }),
  r({ id: "TECH-FETCH-ERROR", title: "URL could not be fetched", category: "technical", severity: "warning", group: "technical", scope: "page",
      why: "The crawler timed out or the connection failed. This may be temporary or caused by bot protection.",
      fix: "Recheck the URL. If it persists, review server/CDN availability and bot-protection rules for verified crawlers." }),
  r({ id: "TECH-REDIRECT-CHAIN", title: "Redirect chain (more than one hop)", category: "technical", severity: "warning", group: "technical", scope: "page",
      why: "Each extra hop slows crawling and users, and can dilute signals.", fix: "Point the first URL (and internal links) directly at the final destination.", autoFix: "planned_m3" }),
  r({ id: "TECH-REDIRECT-LOOP", title: "Redirect loop", category: "technical", severity: "critical", group: "technical", scope: "page",
      why: "The URL never resolves; crawlers and shoppers hit an error.", fix: "Remove or correct the redirect that sends the URL back to an earlier hop.", autoFix: "planned_m3" }),
  r({ id: "TECH-SOFT-404", title: "Possible soft 404", category: "technical", severity: "warning", group: "technical", scope: "page",
      why: "The page returns 200 OK but its content says the page is missing, so search engines may treat it as an error.",
      fix: "Return a real 404/410 status for missing content, or restore the content." }),
  r({ id: "TECH-MIXED-CONTENT", title: "Insecure (http) resources on an https page", category: "technical", severity: "warning", group: "technical", scope: "page",
      why: "Browsers block or warn about mixed content, breaking images/scripts and trust indicators.", fix: "Change resource URLs to https (usually theme settings or section content)." }),
  r({ id: "TECH-SLOW-RESPONSE", title: "Slow server response", category: "technical", severity: "notice", group: "technical", scope: "page",
      why: "Slow time-to-first-byte (measured from the crawler's location) delays rendering. This is a single lab-style sample, not field data.",
      fix: "Reduce heavy Liquid logic and app scripts on this template; compare with PageSpeed field data when connected." }),
  r({ id: "TECH-HTML-LANG", title: "Missing html lang attribute", category: "technical", severity: "notice", group: "technical", scope: "page",
      why: "The lang attribute helps assistive technology and language detection.", fix: "Ensure the theme's <html> tag outputs lang=\"{{ request.locale.iso_code }}\"." }),
  r({ id: "TECH-VIEWPORT", title: "Missing viewport meta tag", category: "technical", severity: "warning", group: "technical", scope: "page",
      why: "Without it, mobile rendering is broken; Google uses mobile-first indexing.", fix: "Add <meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"> to theme.liquid." }),
  // ---- Indexability -----------------------------------------------------
  r({ id: "IDX-NOINDEX-CONFLICT", title: "Noindex on a page that should be indexable", category: "indexability", severity: "critical", group: "technical", scope: "page",
      why: "A noindex directive on the homepage or on URLs listed in the sitemap sends conflicting signals and can remove revenue pages from search.",
      fix: "Remove the noindex (theme code, SEO app or seo.hidden metafield) or remove the URL from the sitemap if exclusion is intended." }),
  r({ id: "IDX-CANONICAL-MISSING", title: "Missing canonical tag", category: "indexability", severity: "warning", group: "technical", scope: "page",
      why: "Without a canonical, duplicates (collection-scoped product URLs, parameters) compete with each other.",
      fix: "Ensure theme.liquid outputs <link rel=\"canonical\" href=\"{{ canonical_url }}\">." }),
  r({ id: "IDX-CANONICAL-MULTIPLE", title: "Multiple canonical tags", category: "indexability", severity: "critical", group: "technical", scope: "page",
      why: "Conflicting canonicals are typically ignored by search engines — usually a theme and an app both output one.",
      fix: "Keep a single canonical source; disable the duplicate in the app or theme." }),
  r({ id: "IDX-CANONICAL-TARGET", title: "Canonical points to a non-200 / redirecting / noindex URL", category: "indexability", severity: "critical", group: "technical", scope: "site",
      why: "A canonical must reference a live, indexable URL, otherwise the page may drop out of search.", fix: "Update the canonical (or the target) so it resolves to a 200, indexable URL." }),
  r({ id: "IDX-SITEMAP-NONCANONICAL", title: "Sitemap lists a non-canonical URL", category: "indexability", severity: "warning", group: "technical", scope: "page",
      why: "Sitemaps should only list canonical, indexable URLs.", fix: "Usually caused by the page's canonical pointing elsewhere; align the canonical or the sitemap entry." }),
  r({ id: "IDX-ROBOTS-BLOCKED-SITEMAP", title: "Sitemap URL blocked by robots.txt", category: "indexability", severity: "warning", group: "technical", scope: "page",
      why: "The URL is submitted for indexing but crawling is disallowed — search engines see contradictory instructions.",
      fix: "Either allow crawling in robots.txt.liquid or remove the URL from the sitemap." }),
  // ---- International ----------------------------------------------------
  r({ id: "INTL-HREFLANG-INVALID", title: "Invalid hreflang value", category: "international", severity: "warning", group: "technical", scope: "page",
      why: "Invalid language/region codes are ignored, so localized pages may be shown to the wrong market.", fix: "Use ISO 639-1 language codes with optional ISO 3166-1 region (e.g. en-CA) or x-default." }),
  r({ id: "INTL-HREFLANG-SELF", title: "hreflang set without self-reference", category: "international", severity: "notice", group: "technical", scope: "page",
      why: "Each localized page should list itself among its alternates.", fix: "Include the page's own URL in its hreflang set (Shopify Markets does this when configured)." }),
  r({ id: "INTL-HREFLANG-RETURN", title: "hreflang alternate does not link back", category: "international", severity: "warning", group: "technical", scope: "site",
      why: "Alternates must be reciprocal or search engines may ignore the annotation.", fix: "Ensure every alternate page lists this page in its own hreflang set." }),
  // ---- Links -------------------------------------------------------------
  r({ id: "LNK-BROKEN-INTERNAL", title: "Broken internal links", category: "links", severity: "critical", group: "technical", scope: "site",
      why: "Links to missing pages waste crawl budget and break shopper journeys.", fix: "Update or remove the link (menus, sections, rich text), or redirect the target URL.", autoFix: "planned_m3" }),
  r({ id: "LNK-BROKEN-EXTERNAL", title: "Broken external links", category: "links", severity: "warning", group: "technical", scope: "site",
      why: "Dead outbound links reduce trust. Timeouts are reported as uncertain and not counted.", fix: "Update or remove the outbound link." }),
  r({ id: "LNK-TO-REDIRECT", title: "Internal links to redirecting URLs", category: "links", severity: "notice", group: "technical", scope: "site",
      why: "Linking straight to the final URL avoids an extra request for crawlers and users.", fix: "Replace the link with the redirect's final destination.", autoFix: "planned_m3" }),
  r({ id: "LNK-ORPHAN", title: "Orphan page candidate", category: "links", severity: "warning", group: "technical", scope: "site",
      why: "The URL is in the sitemap but no crawled page links to it, so it gets little internal authority and may be hard for crawlers to discover.",
      fix: "Link to it from a relevant collection, menu or article — or remove it if obsolete. Confidence depends on crawl coverage." }),
  // ---- On-page ----------------------------------------------------------
  r({ id: "ONP-TITLE-MISSING", title: "Missing title tag", category: "onpage", severity: "critical", group: "onpage", scope: "page",
      why: "The title is the main headline in search results and a strong relevance signal.", fix: "Set the SEO title in Shopify (Search engine listing) or check the theme's <title> output.", autoFix: "planned_m3" }),
  r({ id: "ONP-TITLE-MULTIPLE", title: "Multiple title tags", category: "onpage", severity: "warning", group: "onpage", scope: "page",
      why: "Duplicate <title> tags usually mean theme and app conflict; search engines pick one unpredictably.", fix: "Remove the duplicate output (theme snippet or SEO app)." }),
  r({ id: "ONP-TITLE-LENGTH", title: "Title length outside the typical range", category: "onpage", severity: "notice", group: "onpage", scope: "page",
      why: "Very short titles under-describe the page; very long ones are truncated. Range is a configurable guideline, not a Google rule.",
      fix: "Aim for roughly 15–65 characters with the primary product/collection term first.", autoFix: "planned_m3" }),
  r({ id: "ONP-TITLE-DUPLICATE", title: "Duplicate title across pages", category: "onpage", severity: "warning", group: "onpage", scope: "site",
      why: "Identical titles make pages compete and confuse shoppers in results.", fix: "Write a unique SEO title per page (or use a template with distinguishing variables).", autoFix: "planned_m3" }),
  r({ id: "ONP-DESC-MISSING", title: "Missing meta description", category: "onpage", severity: "warning", group: "onpage", scope: "page",
      why: "Without one, search engines and AI previews pick arbitrary page text.", fix: "Set the meta description in the resource's Search engine listing.", autoFix: "planned_m3" }),
  r({ id: "ONP-DESC-LENGTH", title: "Meta description length outside the typical range", category: "onpage", severity: "notice", group: "onpage", scope: "page",
      why: "Very short descriptions under-sell; long ones are truncated. Configurable guideline.", fix: "Aim for roughly 50–160 characters summarizing the page's offer.", autoFix: "planned_m3" }),
  r({ id: "ONP-DESC-DUPLICATE", title: "Duplicate meta description across pages", category: "onpage", severity: "notice", group: "onpage", scope: "site",
      why: "Repeated descriptions give search engines no page-specific summary.", fix: "Write unique descriptions for key pages.", autoFix: "planned_m3" }),
  r({ id: "ONP-H1-MISSING", title: "Missing H1 heading", category: "onpage", severity: "warning", group: "onpage", scope: "page",
      why: "The H1 states what the page is about for users, assistive tech and crawlers.", fix: "Make the product/collection/page title render as the single H1 in the theme section." }),
  r({ id: "ONP-H1-MULTIPLE", title: "Multiple H1 headings", category: "onpage", severity: "notice", group: "onpage", scope: "page",
      why: "Several H1s (often from the logo or sections) blur the page's main topic.", fix: "Keep one H1; demote section headings to H2." }),
  r({ id: "ONP-HEADING-SKIP", title: "Skipped heading level", category: "onpage", severity: "notice", group: "onpage", scope: "page",
      why: "Jumping levels (e.g. H1 → H4) weakens document structure for assistive tech and parsers.", fix: "Use sequential heading levels in theme sections." }),
  r({ id: "ONP-CONTENT-DUPLICATE", title: "Duplicate main content", category: "onpage", severity: "warning", group: "onpage", scope: "site",
      why: "Pages with identical main content compete; variants and translations are excluded.", fix: "Differentiate the content or consolidate with a canonical/redirect." }),
  r({ id: "SOC-OG-BASICS", title: "Incomplete Open Graph tags", category: "social", severity: "notice", group: "onpage", scope: "page",
      why: "og:title, og:description, og:image and og:url control link previews on social and messaging apps.", fix: "Ensure the theme outputs Open Graph tags (Dawn/Horizon do via meta-tags.liquid) and set a social sharing image." }),
  // ---- Images -------------------------------------------------------------
  r({ id: "IMG-ALT-MISSING", title: "Images missing alt attribute", category: "images", severity: "warning", group: "onpage", scope: "page",
      why: "Alt text describes images for accessibility, image search and AI parsers. Empty alt (decorative) is not counted.", fix: "Add descriptive alt text in Shopify media settings.", autoFix: "planned_m3" }),
  r({ id: "IMG-DIMENSIONS", title: "Content images without width/height", category: "images", severity: "notice", group: "onpage", scope: "page",
      why: "Missing dimensions cause layout shift (CLS) while images load.", fix: "Use the image_tag filter with width/height in theme sections." }),
  r({ id: "IMG-LAZY-FIRST", title: "First content image is lazy-loaded", category: "images", severity: "notice", group: "onpage", scope: "page",
      why: "If the first content image is the LCP element, lazy-loading it delays rendering. Heuristic — confirm with PageSpeed.", fix: "Use loading=\"eager\" and fetchpriority=\"high\" for the main hero/product image." }),
  // ---- Structured data -----------------------------------------------------
  r({ id: "SD-JSONLD-INVALID", title: "Invalid JSON-LD", category: "structured_data", severity: "critical", group: "onpage", scope: "page",
      why: "A JSON-LD block that fails to parse is ignored entirely by search engines.", fix: "Fix the syntax in the theme/app snippet that outputs it (often an unescaped Liquid value)." }),
  r({ id: "SD-PRODUCT-MISSING", title: "No Product structured data", category: "structured_data", severity: "warning", group: "onpage", scope: "page",
      why: "Product markup powers merchant listings and gives AI systems unambiguous product facts.", fix: "Enable Product JSON-LD in the theme or a single SEO app (not both)." }),
  r({ id: "SD-PRODUCT-FIELDS", title: "Product structured data incomplete", category: "structured_data", severity: "warning", group: "onpage", scope: "page",
      why: "Name, image and offer price/currency/availability are needed for merchant listings; brand and GTIN/MPN/SKU strengthen matching.",
      fix: "Populate the missing catalog fields (vendor, barcode, SKU) so the theme can output them. Values are never fabricated." }),
  r({ id: "SD-PRODUCT-DUPLICATE", title: "Multiple competing Product entities", category: "structured_data", severity: "warning", group: "onpage", scope: "page",
      why: "Several Product nodes (theme + app) can conflict on price or availability.", fix: "Keep one Product/ProductGroup source; disable the duplicate output." }),
  r({ id: "SD-ORGANIZATION", title: "No Organization structured data on homepage", category: "structured_data", severity: "notice", group: "onpage", scope: "page",
      why: "Organization markup establishes your brand entity (name, logo, profiles).", fix: "Output Organization JSON-LD on the homepage with logo and sameAs profiles." }),
  r({ id: "SD-WEBSITE", title: "No WebSite structured data on homepage", category: "structured_data", severity: "notice", group: "onpage", scope: "page",
      why: "WebSite markup states the site name used in search results.", fix: "Output WebSite JSON-LD with the store name on the homepage." }),
  r({ id: "SD-BREADCRUMB", title: "No BreadcrumbList structured data", category: "structured_data", severity: "notice", group: "onpage", scope: "page",
      why: "Breadcrumbs explain the page's place in the catalog hierarchy.", fix: "Add BreadcrumbList JSON-LD matching visible breadcrumbs." }),
  r({ id: "SD-ARTICLE", title: "No Article structured data on blog post", category: "structured_data", severity: "notice", group: "onpage", scope: "page",
      why: "Article/BlogPosting markup states author, dates and headline.", fix: "Output BlogPosting JSON-LD in the article template." }),
  // ---- GEO ---------------------------------------------------------------
  r({ id: "GEO-ACCESS-HTTP", title: "Page not reachable for AI crawlers", category: "geo", severity: "critical", group: "geo", geoDimension: "access", scope: "page",
      why: "AI search systems can only use pages that respond successfully.", fix: "Resolve the error status first." }),
  r({ id: "GEO-ACCESS-PASSWORD", title: "Storefront is password protected", category: "geo", severity: "critical", group: "geo", geoDimension: "access", scope: "page",
      why: "A password gate hides the whole store from every crawler.", fix: "Remove the storefront password when the store is ready to launch." }),
  r({ id: "GEO-ACCESS-AI-BOTS", title: "AI search/retrieval crawlers blocked by robots.txt", category: "geo", severity: "warning", group: "geo", geoDimension: "access", scope: "page",
      why: "Blocking retrieval bots (e.g. OAI-SearchBot, PerplexityBot, Claude-SearchBot) prevents those engines from fetching the page to cite it. Training bots are a separate merchant choice and are not scored.",
      fix: "Review robots.txt.liquid; allow the retrieval bots you want to be cited by." }),
  r({ id: "GEO-INDEXABLE", title: "Page not eligible for indexing", category: "geo", severity: "warning", group: "geo", geoDimension: "indexability", scope: "page",
      why: "Most AI answer engines ground on search indexes; non-indexable pages are unlikely to be used.", fix: "Resolve noindex/robots/canonical issues for pages you want discovered." }),
  r({ id: "GEO-ENTITY-PRODUCT", title: "Product facts incomplete for AI systems", category: "geo", severity: "warning", group: "geo", geoDimension: "entity", scope: "page",
      why: "Machine-readable name, description, image, brand, price, currency, availability and an identifier let AI systems state accurate facts about the product.",
      fix: "Fill the missing catalog fields; structured data then reflects them. Facts are never invented." }),
  r({ id: "GEO-ENTITY-ORG", title: "Brand entity incomplete", category: "geo", severity: "notice", group: "geo", geoDimension: "entity", scope: "page",
      why: "A complete Organization entity (name, URL, logo, social profiles, contact) helps engines identify and describe your brand consistently.",
      fix: "Add the missing Organization properties on the homepage." }),
  r({ id: "GEO-ANSWER-SERVER-CONTENT", title: "Main content depends on JavaScript", category: "geo", severity: "warning", group: "geo", geoDimension: "answer", scope: "page",
      why: "Many AI crawlers do not execute JavaScript; content that only appears after rendering may be invisible to them.",
      fix: "Render key product/collection content in Liquid (server-side) rather than client-side apps." }),
  r({ id: "GEO-ANSWER-POLICIES", version: 2, title: "Shipping/returns information not linked", category: "geo", severity: "notice", group: "geo", geoDimension: "answer", scope: "page",
      why: "Shoppers and AI assistants look for shipping and return terms; linking Shopify's policy pages makes them discoverable.",
      fix: "Link your shipping/delivery and returns/refund pages (Shopify policies or your own pages) from the footer menu." }),
  r({ id: "GEO-ANSWER-DESCRIPTION", title: "Product description missing from structured data", category: "geo", severity: "notice", group: "geo", geoDimension: "answer", scope: "page",
      why: "A factual description gives answer engines quotable product information.", fix: "Write a product description in Shopify; the theme exposes it in Product JSON-LD." }),
  r({ id: "GEO-EVIDENCE-PRICE", title: "Structured price conflicts with page metadata", category: "geo", severity: "warning", group: "geo", geoDimension: "evidence", scope: "page",
      why: "When JSON-LD price/currency disagrees with the page's own price metadata, engines may show wrong prices or distrust the data.",
      fix: "Remove stale/duplicate structured data so one source reflects the live price." }),
];

export const RULE_BY_ID = new Map(RULES.map((d) => [d.id, d]));
export function ruleOf(id: string): RuleDef {
  const d = RULE_BY_ID.get(id);
  if (!d) throw new Error(`Unknown rule ${id}`);
  return d;
}

export const CATEGORY_LABEL: Record<Category, string> = {
  technical: "Technical",
  indexability: "Indexability",
  international: "International",
  links: "Internal links",
  onpage: "On-page",
  social: "Social",
  images: "Images",
  structured_data: "Structured data",
  geo: "GEO readiness",
};
