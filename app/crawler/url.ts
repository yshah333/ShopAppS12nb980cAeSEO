/**
 * URL normalization and Shopify page-type classification.
 *
 * Normalization keeps distinct resources distinct (locales, variants,
 * pagination) while collapsing pure noise (fragments, tracking params,
 * default ports, host case). Path case is preserved.
 */

const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
  "gclid", "gbraid", "wbraid", "fbclid", "msclkid", "mc_cid", "mc_eid", "_ga", "_gl",
  "ref", "_pos", "_sid", "_ss", "_psq", "_fid", // Shopify search/recommendation tracking
]);

export function normalizeUrl(input: string, base?: string): string | null {
  let u: URL;
  try {
    u = base ? new URL(input, base) : new URL(input);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  u.hash = "";
  u.username = "";
  u.password = "";
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === "http:" && u.port === "80") || (u.protocol === "https:" && u.port === "443")) {
    u.port = "";
  }
  const kept = [...u.searchParams.entries()].filter(
    ([k]) => !TRACKING_PARAMS.has(k.toLowerCase()),
  );
  kept.sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  u.search = "";
  for (const [k, v] of kept) u.searchParams.append(k, v);
  if (!u.pathname) u.pathname = "/";
  return u.toString();
}

export function originOf(url: string): string {
  const u = new URL(url);
  return `${u.protocol}//${u.host}`.toLowerCase();
}

export function normalizeOrigin(input: string): string | null {
  const withScheme = /^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`;
  const n = normalizeUrl(withScheme);
  return n ? originOf(n) : null;
}

export type PageType =
  | "home"
  | "product"
  | "collection"
  | "collection_list"
  | "collection_tag"
  | "page"
  | "article"
  | "blog"
  | "policy"
  | "search"
  | "cart"
  | "account"
  | "other";

// Locale/market subfolder prefixes: /fr, /en-ca, /pt-br, /zh-hant-tw ...
const LOCALE_PREFIX = /^\/([a-z]{2,3}(?:-[a-z]{2,4})?(?:-[a-z]{2})?)(?=\/|$)/i;
const KNOWN_ROOTS = new Set([
  "products", "collections", "pages", "blogs", "policies", "search", "cart", "account", "checkout", "checkouts", "apps", "tools",
]);

export function splitLocale(pathname: string): { locale: string | null; rest: string } {
  const m = pathname.match(LOCALE_PREFIX);
  if (m && !KNOWN_ROOTS.has(m[1].toLowerCase())) {
    const rest = pathname.slice(m[0].length) || "/";
    // Only treat as locale when followed by a Shopify root (or is the locale home).
    const first = rest.split("/")[1] ?? "";
    if (rest === "/" || KNOWN_ROOTS.has(first)) return { locale: m[1].toLowerCase(), rest };
  }
  return { locale: null, rest: pathname };
}

export function classifyShopifyPath(pathname: string): { pageType: PageType; locale: string | null } {
  const { locale, rest } = splitLocale(pathname);
  const seg = rest.split("/").filter(Boolean);
  let pageType: PageType = "other";
  if (seg.length === 0) pageType = "home";
  else if (seg[0] === "products" && seg.length >= 2) pageType = "product";
  else if (seg[0] === "collections" && seg.length === 1) pageType = "collection_list";
  else if (seg[0] === "collections" && seg[2] === "products" && seg.length >= 4) pageType = "product";
  else if (seg[0] === "collections" && seg.length === 2) pageType = "collection";
  else if (seg[0] === "collections" && seg.length >= 3) pageType = "collection_tag"; // tag-filtered view
  else if (seg[0] === "pages" && seg.length >= 2) pageType = "page";
  else if (seg[0] === "blogs" && seg.length >= 3 && seg[2] !== "tagged") pageType = "article";
  else if (seg[0] === "blogs" && seg.length >= 2) pageType = "blog";
  else if (seg[0] === "policies") pageType = "policy";
  else if (seg[0] === "search") pageType = "search";
  else if (seg[0] === "cart") pageType = "cart";
  else if (seg[0] === "account" || seg[0] === "checkout" || seg[0] === "checkouts") pageType = "account";
  return { pageType, locale };
}

/** Routes the crawler must never fetch (private, transactional or infinite). */
const NON_HTML_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|pdf|mp4|webm|mov|m4v|mp3|wav|zip|gz|css|js|mjs|map|json|xml|txt|md|csv|woff2?|ttf|otf|eot)$/i;

export function isExcludedPath(pathname: string, search: string): string | null {
  const { rest } = splitLocale(pathname);
  if (/^\/cdn-cgi\//.test(pathname)) return "cdn_service_route"; // e.g. Cloudflare email obfuscation
  if (/^\/cdn\//.test(rest) || NON_HTML_EXT.test(pathname)) return "non_html_resource";
  if (/^\/(customer_authentication|customer_identity|services|sf_)/.test(rest)) return "private_or_transactional_route";
  if (/^\/(cart|checkout|checkouts|account|orders)(\/|$)/.test(rest)) return "private_or_transactional_route";
  if (/^\/(apps|tools)\//.test(rest)) return "app_proxy_route";
  if (/^\/search(\/|$)/.test(rest)) return "internal_search";
  if (/[?&](sort_by|filter\.|q=|page=\d{3,})/.test(search)) return "faceted_or_deep_pagination";
  if (/\+/.test(rest) && rest.startsWith("/collections/")) return "tag_filter_combination";
  return null;
}

export const PAGE_TYPE_LABEL: Record<PageType, string> = {
  home: "Homepage",
  product: "Product",
  collection: "Collection",
  collection_list: "Collection list",
  collection_tag: "Collection tag filter",
  page: "Page",
  article: "Blog article",
  blog: "Blog",
  policy: "Policy",
  search: "Search",
  cart: "Cart",
  account: "Account",
  other: "Other",
};

/**
 * Crawl priority adjustment: canonical resources first; collection-scoped
 * product URLs (canonicalize to /products/...) and tag-filter views last, so a
 * limited crawl is spent on distinct pages.
 */
export function priorityAdjustment(pathname: string, pageType: PageType): number {
  const { rest } = splitLocale(pathname);
  if (pageType === "collection_tag") return -25;
  if (pageType === "product" && rest.startsWith("/collections/")) return -15;
  return 0;
}

/** Template groups used for dashboard/store-level scoring. */
export type TemplateGroup = "home" | "product" | "collection" | "content" | "other";
export function templateGroup(t: PageType): TemplateGroup {
  if (t === "home") return "home";
  if (t === "product") return "product";
  if (t === "collection" || t === "collection_list") return "collection";
  if (t === "page" || t === "article" || t === "blog") return "content";
  return "other";
}
export const TEMPLATE_GROUP_LABEL: Record<TemplateGroup, string> = {
  home: "Homepage",
  product: "Product pages",
  collection: "Collection pages",
  content: "Pages & blog",
  other: "Other pages",
};
