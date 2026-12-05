/**
 * Page-level rule evaluation. Pure: page evidence in, check results out.
 * Every result carries observed vs expected values (C07).
 */
import type { Extraction } from "../extract";
import type { PageType } from "../url";
import type { RedirectHop } from "../safe-fetch";

export type CheckStatus = "pass" | "fail" | "partial" | "na";

export interface CheckResult {
  ruleId: string;
  status: CheckStatus;
  score?: number; // 0..1 for partial
  observed?: string;
  expected?: string;
  element?: string; // disambiguates multiple findings of one rule on one URL
  evidence?: Record<string, unknown>;
  confidence?: "high" | "medium" | "low";
}

export type Indexability =
  | "eligible"
  | "noindex"
  | "robots_blocked"
  | "redirect"
  | "http_error"
  | "alternate_canonical"
  | "unknown";

export interface BotAccess {
  token: string;
  allowed: boolean;
  scored: boolean;
  purpose: string;
}

export interface PageEvidence {
  url: string; // normalized requested URL
  pageType: PageType;
  status: number | null;
  finalUrl: string;
  chain: RedirectHop[];
  fetchError?: { code: string; message: string };
  timingMs: number;
  contentType: string | null;
  isHtml: boolean;
  extraction?: Extraction;
  directives: Set<string>;
  xRobotsTag?: string;
  inSitemap: boolean;
  robotsAllowed: boolean; // for Googlebot / "*" (search eligibility)
  botAccess: BotAccess[];
  rendered?: { wordCount: number; title: string | null; h1Count: number } | null;
}

export function classifyIndexability(e: PageEvidence): Indexability {
  if (!e.robotsAllowed) return "robots_blocked";
  if (e.chain.length > 0) return "redirect";
  if (e.status === null) return "unknown";
  if (e.status >= 400) return "http_error";
  if (e.status >= 300) return "redirect";
  if (e.directives.has("noindex")) return "noindex";
  const canon = e.extraction?.canonicals ?? [];
  if (canon.length === 1 && canon[0] !== e.url && canon[0] !== e.finalUrl) return "alternate_canonical";
  if (!e.isHtml) return "unknown";
  return "eligible";
}

const HREFLANG_RE = /^(x-default|[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?)$/i;
const SLOW_MS = 1000;

const pass = (ruleId: string, extra: Partial<CheckResult> = {}): CheckResult => ({ ruleId, status: "pass", ...extra });
const fail = (ruleId: string, extra: Partial<CheckResult> = {}): CheckResult => ({ ruleId, status: "fail", ...extra });
const na = (ruleId: string): CheckResult => ({ ruleId, status: "na" });
const partial = (ruleId: string, score: number, extra: Partial<CheckResult> = {}): CheckResult => ({
  ruleId,
  status: score >= 1 ? "pass" : score <= 0 ? "fail" : "partial",
  score: Math.max(0, Math.min(1, score)),
  ...extra,
});

function isProductLike(t: PageType) {
  return t === "product";
}

export function evaluatePage(e: PageEvidence): { checks: CheckResult[]; indexability: Indexability } {
  const out: CheckResult[] = [];
  const indexability = classifyIndexability(e);
  const x = e.extraction;
  const ok2xx = e.status !== null && e.status >= 200 && e.status < 300;

  // ---- HTTP & fetch ----
  if (e.fetchError && e.fetchError.code === "redirect_loop") {
    out.push(fail("TECH-REDIRECT-LOOP", { observed: e.chain.map((h) => `${h.status} ${h.url}`).join(" → ") + ` → ${e.finalUrl}`, expected: "Redirects resolve to a final 200 URL", evidence: { chain: e.chain } }));
  } else {
    out.push(pass("TECH-REDIRECT-LOOP"));
  }
  if (e.fetchError && e.fetchError.code !== "redirect_loop" && e.fetchError.code !== "too_large") {
    out.push(fail("TECH-FETCH-ERROR", { observed: `${e.fetchError.code}: ${e.fetchError.message}`, expected: "Successful response", confidence: e.fetchError.code === "timeout" ? "low" : "medium" }));
  }
  if (e.status !== null) {
    out.push(e.status >= 400
      ? fail("TECH-HTTP-STATUS", { observed: `HTTP ${e.status}`, expected: "HTTP 200" })
      : pass("TECH-HTTP-STATUS", { observed: `HTTP ${e.status}` }));
  }
  if (e.chain.length > 1) {
    out.push(fail("TECH-REDIRECT-CHAIN", { observed: `${e.chain.length} hops: ${e.chain.map((h) => `${h.status} ${h.url}`).join(" → ")} → ${e.finalUrl}`, expected: "At most one redirect", evidence: { chain: e.chain } }));
  } else if (e.chain.length === 1) {
    out.push(pass("TECH-REDIRECT-CHAIN"));
  }

  // A redirecting URL is not a page: its destination is crawled separately.
  if (e.chain.length > 0) return { checks: out, indexability };

  // Everything below needs an HTML 2xx document.
  const htmlOk = ok2xx && e.isHtml && !!x;
  // Error/non-HTML URLs are reported once via TECH-HTTP-STATUS / TECH-FETCH-ERROR;
  // GEO access is only scored on pages (avoids double-counting one defect).
  if (!htmlOk || !x) return { checks: out, indexability };

  // ---- Technical ----
  out.push(x.soft404Signals.length
    ? fail("TECH-SOFT-404", { observed: x.soft404Signals.join("; "), expected: "200 pages show real content (or return 404)", confidence: "medium" })
    : pass("TECH-SOFT-404"));
  if (e.finalUrl.startsWith("https:")) {
    out.push(x.mixedContent.length
      ? fail("TECH-MIXED-CONTENT", { observed: `${x.mixedContent.length} http:// resource(s)`, expected: "All resources over https", evidence: { resources: x.mixedContent } })
      : pass("TECH-MIXED-CONTENT"));
  }
  out.push(e.timingMs > SLOW_MS
    ? fail("TECH-SLOW-RESPONSE", { observed: `${e.timingMs} ms to first byte (crawler sample)`, expected: `≤ ${SLOW_MS} ms`, confidence: "low" })
    : pass("TECH-SLOW-RESPONSE", { observed: `${e.timingMs} ms` }));
  out.push(x.lang ? pass("TECH-HTML-LANG", { observed: x.lang }) : fail("TECH-HTML-LANG", { observed: "missing", expected: 'lang="en" (or the page locale)' }));
  out.push(x.viewport ? pass("TECH-VIEWPORT") : fail("TECH-VIEWPORT", { observed: "missing", expected: "meta viewport present" }));

  // ---- Indexability ----
  const noindex = e.directives.has("noindex");
  if (noindex && (e.inSitemap || e.pageType === "home")) {
    out.push(fail("IDX-NOINDEX-CONFLICT", { observed: `noindex (${[...e.directives].join(", ")})${e.inSitemap ? " and listed in sitemap" : " on homepage"}`, expected: "Indexable", evidence: { metaRobots: x.metaRobots, xRobotsTag: e.xRobotsTag ?? null } }));
  } else {
    out.push(pass("IDX-NOINDEX-CONFLICT"));
  }
  if (x.canonicals.length === 0) {
    out.push(noindex ? na("IDX-CANONICAL-MISSING") : fail("IDX-CANONICAL-MISSING", { observed: "no <link rel=canonical>", expected: "One absolute canonical URL" }));
    out.push(na("IDX-CANONICAL-MULTIPLE"));
  } else if (new Set(x.canonicals).size > 1) {
    out.push(pass("IDX-CANONICAL-MISSING"));
    out.push(fail("IDX-CANONICAL-MULTIPLE", { observed: x.canonicals.join(" | "), expected: "Exactly one canonical", evidence: { canonicals: x.canonicalRaw } }));
  } else {
    out.push(pass("IDX-CANONICAL-MISSING", { observed: x.canonicals[0] }));
    out.push(x.canonicals.length > 1
      ? fail("IDX-CANONICAL-MULTIPLE", { observed: `${x.canonicals.length} identical canonical tags`, expected: "Exactly one canonical", confidence: "medium" })
      : pass("IDX-CANONICAL-MULTIPLE"));
  }
  if (e.inSitemap) {
    out.push(indexability === "alternate_canonical"
      ? fail("IDX-SITEMAP-NONCANONICAL", { observed: `canonical → ${x.canonicals[0]}`, expected: "Sitemap URL is its own canonical" })
      : pass("IDX-SITEMAP-NONCANONICAL"));
  }

  // ---- International ----
  if (x.hreflang.length) {
    const invalid = x.hreflang.filter((h) => !HREFLANG_RE.test(h.hreflang));
    out.push(invalid.length
      ? fail("INTL-HREFLANG-INVALID", { observed: invalid.map((h) => h.hreflang).join(", "), expected: "ISO language[-region] or x-default" })
      : pass("INTL-HREFLANG-INVALID"));
    const self = x.hreflang.some((h) => h.href === e.url || h.href === e.finalUrl);
    out.push(self ? pass("INTL-HREFLANG-SELF") : fail("INTL-HREFLANG-SELF", { observed: `${x.hreflang.length} alternates, none for this URL`, expected: "Self-referencing hreflang" }));
  }

  // ---- On-page ----
  const title = x.titles[0] ?? "";
  if (!title) out.push(fail("ONP-TITLE-MISSING", { observed: "empty or missing", expected: "Descriptive <title>" }));
  else {
    out.push(pass("ONP-TITLE-MISSING", { observed: title }));
    out.push(title.length < 15 || title.length > 65
      ? fail("ONP-TITLE-LENGTH", { observed: `${title.length} chars: "${title.slice(0, 90)}"`, expected: "≈15–65 characters" })
      : pass("ONP-TITLE-LENGTH", { observed: `${title.length} chars` }));
  }
  out.push(x.titles.length > 1 ? fail("ONP-TITLE-MULTIPLE", { observed: `${x.titles.length} <title> tags`, expected: "1", evidence: { titles: x.titles } }) : pass("ONP-TITLE-MULTIPLE"));
  const desc = x.metaDescriptions.find((d) => d) ?? "";
  if (!desc) out.push(fail("ONP-DESC-MISSING", { observed: "missing", expected: "Page-specific meta description" }));
  else {
    out.push(pass("ONP-DESC-MISSING"));
    out.push(desc.length < 50 || desc.length > 160
      ? fail("ONP-DESC-LENGTH", { observed: `${desc.length} chars`, expected: "≈50–160 characters" })
      : pass("ONP-DESC-LENGTH", { observed: `${desc.length} chars` }));
  }
  out.push(x.h1s.length === 0 ? fail("ONP-H1-MISSING", { observed: "no <h1>", expected: "One H1" }) : pass("ONP-H1-MISSING", { observed: x.h1s[0] }));
  if (x.h1s.length > 1) out.push(fail("ONP-H1-MULTIPLE", { observed: `${x.h1s.length} H1s: ${x.h1s.slice(0, 4).map((h) => `"${h.slice(0, 40)}"`).join(", ")}`, expected: "One H1" }));
  else if (x.h1s.length === 1) out.push(pass("ONP-H1-MULTIPLE"));
  const skips: string[] = [];
  for (let i = 1; i < x.headings.length; i++) {
    const prev = x.headings[i - 1].level;
    const cur = x.headings[i].level;
    if (cur > prev + 1) skips.push(`H${prev} → H${cur} ("${x.headings[i].text.slice(0, 40)}")`);
  }
  if (x.headings.length > 1) out.push(skips.length ? fail("ONP-HEADING-SKIP", { observed: skips.slice(0, 5).join("; "), expected: "Sequential levels", evidence: { skips } }) : pass("ONP-HEADING-SKIP"));
  const og = ["og:title", "og:description", "og:image", "og:url"];
  const ogPresent = og.filter((k) => x.social[k]);
  out.push(partial("SOC-OG-BASICS", ogPresent.length / og.length, { observed: ogPresent.length === og.length ? "complete" : `missing: ${og.filter((k) => !x.social[k]).join(", ")}`, expected: og.join(", ") }));

  // ---- Images ----
  const content = x.images;
  if (content.length) {
    const missing = content.filter((i) => i.alt === null);
    out.push(partial("IMG-ALT-MISSING", 1 - missing.length / content.length, {
      observed: missing.length ? `${missing.length} of ${content.length} images have no alt attribute` : `all ${content.length} images have alt`,
      expected: "alt attribute on every image (empty alt for decorative)",
      evidence: { examples: missing.slice(0, 10).map((i) => i.src) },
    }));
    const main = content.filter((i) => i.inMain);
    if (main.length) {
      const noDims = main.filter((i) => !i.width || !i.height);
      out.push(partial("IMG-DIMENSIONS", 1 - noDims.length / main.length, { observed: noDims.length ? `${noDims.length} of ${main.length} content images lack width/height` : "all set", expected: "width and height attributes", evidence: { examples: noDims.slice(0, 10).map((i) => i.src) } }));
      out.push(main[0].loading === "lazy"
        ? fail("IMG-LAZY-FIRST", { observed: `first content image loading="lazy": ${main[0].src}`, expected: 'loading="eager" for the likely LCP image', confidence: "low" })
        : pass("IMG-LAZY-FIRST"));
    }
  }

  // ---- Structured data ----
  out.push(x.jsonLd.parseErrors.length
    ? fail("SD-JSONLD-INVALID", { observed: x.jsonLd.parseErrors.map((p) => `block ${p.index + 1}: ${p.message}`).join("; "), expected: "Valid JSON", evidence: { errors: x.jsonLd.parseErrors } })
    : x.jsonLd.blocks ? pass("SD-JSONLD-INVALID") : na("SD-JSONLD-INVALID"));
  const product = x.products[0];
  if (isProductLike(e.pageType)) {
    if (!product) out.push(fail("SD-PRODUCT-MISSING", { observed: `types found: ${x.jsonLd.types.join(", ") || "none"}`, expected: "Product or ProductGroup JSON-LD" }));
    else {
      out.push(pass("SD-PRODUCT-MISSING", { observed: product.type }));
      const offer = product.offers[0];
      const required = { name: !!product.name, image: product.imageCount > 0, "offers.price": !!offer?.price, "offers.priceCurrency": !!offer?.priceCurrency, "offers.availability": !!offer?.availability };
      const recommended = { brand: !!product.brand, "gtin/mpn/sku": !!(product.gtin || product.mpn || product.sku) };
      const all = { ...required, ...recommended };
      const reqOk = Object.values(required).filter(Boolean).length;
      const recOk = Object.values(recommended).filter(Boolean).length;
      // Required properties weigh 2, recommended 1.
      const score = (reqOk * 2 + recOk) / (Object.keys(required).length * 2 + Object.keys(recommended).length);
      const missing = Object.entries(all).filter(([, v]) => !v).map(([k]) => k);
      out.push(partial("SD-PRODUCT-FIELDS", score, { observed: missing.length ? `missing: ${missing.join(", ")}` : "complete", expected: Object.keys(all).join(", "), evidence: { product } }));
      const products = x.products.filter((p) => p.type === "Product" || p.type === "ProductGroup");
      out.push(products.length > 1
        ? fail("SD-PRODUCT-DUPLICATE", { observed: `${products.length} Product/ProductGroup entities`, expected: "1", evidence: { prices: products.map((p) => p.offers[0]?.price ?? null) } })
        : pass("SD-PRODUCT-DUPLICATE"));
    }
    if (e.pageType === "product") out.push(x.hasBreadcrumbList ? pass("SD-BREADCRUMB") : fail("SD-BREADCRUMB", { observed: "none", expected: "BreadcrumbList" }));
  }
  if (e.pageType === "collection") out.push(x.hasBreadcrumbList ? pass("SD-BREADCRUMB") : fail("SD-BREADCRUMB", { observed: "none", expected: "BreadcrumbList" }));
  if (e.pageType === "home") {
    out.push(x.organizations.length ? pass("SD-ORGANIZATION", { observed: x.organizations[0].type }) : fail("SD-ORGANIZATION", { observed: "none", expected: "Organization JSON-LD" }));
    out.push(x.hasWebSite ? pass("SD-WEBSITE") : fail("SD-WEBSITE", { observed: "none", expected: "WebSite JSON-LD" }));
  }
  if (e.pageType === "article") out.push(x.hasArticle ? pass("SD-ARTICLE") : fail("SD-ARTICLE", { observed: "none", expected: "Article/BlogPosting JSON-LD" }));

  // ---- GEO ----
  out.push(pass("GEO-ACCESS-HTTP"));
  out.push(x.passwordPage ? fail("GEO-ACCESS-PASSWORD", { observed: "password page served", expected: "Public storefront" }) : pass("GEO-ACCESS-PASSWORD"));
  const scored = e.botAccess.filter((b) => b.scored);
  if (scored.length) {
    const blocked = scored.filter((b) => !b.allowed);
    out.push(partial("GEO-ACCESS-AI-BOTS", 1 - blocked.length / scored.length, {
      observed: blocked.length ? `blocked: ${blocked.map((b) => b.token).join(", ")}` : `all ${scored.length} search/retrieval crawlers allowed`,
      expected: "Search and AI-retrieval crawlers allowed",
      evidence: { bots: e.botAccess },
    }));
  }
  out.push(indexability === "eligible" || indexability === "alternate_canonical"
    ? pass("GEO-INDEXABLE", { observed: indexability })
    : fail("GEO-INDEXABLE", { observed: indexability, expected: "eligible" }));
  if (e.pageType === "product") {
    if (product) {
      const offer = product.offers[0];
      const facts = { name: !!product.name, description: product.descriptionLength > 0, image: product.imageCount > 0, brand: !!product.brand, price: !!offer?.price, currency: !!offer?.priceCurrency, availability: !!offer?.availability, identifier: !!(product.gtin || product.mpn || product.sku) };
      const have = Object.values(facts).filter(Boolean).length;
      out.push(partial("GEO-ENTITY-PRODUCT", have / Object.keys(facts).length, { observed: have === 8 ? "complete" : `missing: ${Object.entries(facts).filter(([, v]) => !v).map(([k]) => k).join(", ")}`, expected: Object.keys(facts).join(", ") }));
      out.push(product.descriptionLength > 0 ? pass("GEO-ANSWER-DESCRIPTION") : fail("GEO-ANSWER-DESCRIPTION", { observed: "empty description", expected: "Product description in structured data" }));
      // Evidence consistency: JSON-LD price vs og:price metadata (when both exist).
      if (x.ogPrice?.amount && offer?.price) {
        const a = Number(String(x.ogPrice.amount).replace(/[^0-9.]/g, ""));
        const prices = product.offers.map((o) => Number(String(o.price ?? "").replace(/[^0-9.]/g, ""))).filter((n) => Number.isFinite(n));
        const priceMatch = prices.some((p) => Math.abs(p - a) < 0.005);
        const curMatch = !x.ogPrice.currency || !offer.priceCurrency || x.ogPrice.currency.toUpperCase() === offer.priceCurrency.toUpperCase();
        out.push(priceMatch && curMatch
          ? pass("GEO-EVIDENCE-PRICE", { observed: `${offer.price} ${offer.priceCurrency ?? ""}` })
          : fail("GEO-EVIDENCE-PRICE", { observed: `JSON-LD ${prices.join("/")} ${offer.priceCurrency ?? ""} vs og:price ${x.ogPrice.amount} ${x.ogPrice.currency ?? ""}`, expected: "Same price and currency" }));
      }
    } else {
      out.push(fail("GEO-ENTITY-PRODUCT", { observed: "no product entity", expected: "Product facts in structured data" }));
    }
  }
  if (e.pageType === "home") {
    const org = x.organizations[0];
    if (org) {
      const facts = { name: !!org.name, url: !!org.url, logo: org.logo, sameAs: org.sameAs > 0, contact: org.contact };
      const have = Object.values(facts).filter(Boolean).length;
      out.push(partial("GEO-ENTITY-ORG", have / 5, { observed: have === 5 ? "complete" : `missing: ${Object.entries(facts).filter(([, v]) => !v).map(([k]) => k).join(", ")}`, expected: Object.keys(facts).join(", ") }));
    } else {
      out.push(fail("GEO-ENTITY-ORG", { observed: "no Organization entity", expected: "Organization with name, url, logo, sameAs, contact" }));
    }
  }
  if (e.pageType === "home" || e.pageType === "product") {
    const shipping = x.policySignals.shipping;
    const returns = x.policySignals.returns;
    out.push(partial("GEO-ANSWER-POLICIES", (Number(shipping) + Number(returns)) / 2, { observed: `shipping/delivery info ${shipping ? "linked" : "not linked"}, returns/refund info ${returns ? "linked" : "not linked"}`, expected: "Both linked", evidence: { policyLinks: x.policyLinks } }));
  }
  if (e.rendered) {
    const raw = x.wordCount;
    const rend = e.rendered.wordCount;
    const dependent = rend >= 40 && raw < rend * 0.5;
    out.push(dependent
      ? fail("GEO-ANSWER-SERVER-CONTENT", { observed: `${raw} words in raw HTML vs ${rend} after JavaScript rendering`, expected: "Key content present without JavaScript", evidence: { rawWords: raw, renderedWords: rend, renderedTitle: e.rendered.title } })
      : pass("GEO-ANSWER-SERVER-CONTENT", { observed: `${raw} raw / ${rend} rendered words` }));
  }

  // A canonicalized duplicate (e.g. /collections/x/products/y → /products/y) is
  // represented by its canonical page: keep only technical/indexability checks
  // so content findings are reported once, on the canonical URL.
  if (indexability === "alternate_canonical") {
    return { checks: out.filter((c) => /^(TECH|IDX|INTL)-/.test(c.ruleId)), indexability };
  }
  return { checks: out, indexability };
}
