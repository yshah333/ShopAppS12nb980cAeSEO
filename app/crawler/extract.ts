/**
 * Raw-HTML extraction (C04, D01). Pure function: HTML in, bounded evidence out.
 */
import { createHash } from "node:crypto";
import * as cheerio from "cheerio";
import { normalizeUrl } from "./url";

export interface ImageRef {
  src: string;
  alt: string | null; // null = alt attribute missing; "" = decorative
  width: string | null;
  height: string | null;
  loading: string | null;
  inMain: boolean;
}

export interface LinkRef {
  href: string; // normalized absolute
  anchor: string;
  rel: string | null;
  navigational: boolean;
}

export interface OfferFacts {
  price: string | null;
  priceCurrency: string | null;
  availability: string | null;
  url: string | null;
}

export interface ProductFacts {
  type: string; // Product | ProductGroup
  name: string | null;
  descriptionLength: number;
  imageCount: number;
  brand: string | null;
  sku: string | null;
  gtin: string | null;
  mpn: string | null;
  offers: OfferFacts[];
  hasAggregateRating: boolean;
  hasReview: boolean;
  variantCount: number;
}

export interface OrganizationFacts {
  type: string;
  name: string | null;
  url: string | null;
  logo: boolean;
  sameAs: number;
  contact: boolean;
  address: boolean;
}

export interface JsonLdSummary {
  blocks: number;
  parseErrors: { index: number; message: string; excerpt: string }[];
  types: string[]; // all @type values found (top-level + @graph + nested main entities)
  typeCounts: Record<string, number>;
  raw: string[]; // bounded raw blocks for the viewer
}

export interface Extraction {
  lang: string | null;
  titles: string[];
  metaDescriptions: string[];
  metaRobots: string[];
  canonicals: string[];
  canonicalRaw: string[];
  hreflang: { hreflang: string; href: string }[];
  viewport: boolean;
  headings: { level: number; text: string }[];
  h1s: string[];
  social: Record<string, string>;
  ogPrice: { amount: string | null; currency: string | null } | null;
  jsonLd: JsonLdSummary;
  microdataTypes: string[];
  rdfaTypes: string[];
  products: ProductFacts[];
  organizations: OrganizationFacts[];
  hasBreadcrumbList: boolean;
  hasWebSite: boolean;
  hasArticle: boolean;
  images: ImageRef[];
  imageCount: number;
  links: LinkRef[];
  linkCount: number;
  wordCount: number;
  contentHash: string | null;
  textExcerpt: string;
  mixedContent: string[];
  shopify: { detected: boolean; theme: Record<string, unknown> | null };
  passwordPage: boolean;
  mainScriptCount: number; // inline/external scripts inside the main content area
  soft404Signals: string[];
  policyLinks: string[];
  policySignals: { shipping: boolean; returns: boolean };
}

const MAX_IMAGES = 200;
const MAX_LINKS = 1500;
const MAX_HEADINGS = 150;
const MAX_JSONLD_RAW = 20_000;

const clean = (s: string | undefined | null) => (s ?? "").replace(/\s+/g, " ").trim();

function asArray<T>(v: T | T[] | undefined | null): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

function typesOf(node: Record<string, unknown>): string[] {
  return asArray(node["@type"] as string | string[]).filter((t): t is string => typeof t === "string");
}

function textOf(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (v && typeof v === "object" && "name" in v && typeof (v as { name: unknown }).name === "string") {
    return (v as { name: string }).name;
  }
  return null;
}

/** Walk JSON-LD values collecting every object node with an @type. */
function collectNodes(value: unknown, out: Record<string, unknown>[], depth = 0) {
  if (depth > 8 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const v of value) collectNodes(v, out, depth + 1);
    return;
  }
  const obj = value as Record<string, unknown>;
  if (obj["@type"]) out.push(obj);
  for (const [k, v] of Object.entries(obj)) {
    if (k === "@context") continue;
    collectNodes(v, out, depth + 1);
  }
}

function offerFacts(o: Record<string, unknown>): OfferFacts {
  const spec = (o.priceSpecification ?? null) as Record<string, unknown> | null;
  const price = textOf(o.price) ?? textOf(o.lowPrice) ?? (spec ? textOf(spec.price) : null);
  const currency = textOf(o.priceCurrency) ?? (spec ? textOf(spec.priceCurrency) : null);
  return {
    price,
    priceCurrency: currency,
    availability: textOf(o.availability),
    url: textOf(o.url),
  };
}

function productFacts(node: Record<string, unknown>, type: string): ProductFacts {
  const offers: OfferFacts[] = [];
  for (const o of asArray(node.offers as Record<string, unknown> | Record<string, unknown>[])) {
    if (o && typeof o === "object") {
      offers.push(offerFacts(o));
      for (const inner of asArray((o as Record<string, unknown>).offers as Record<string, unknown>[])) {
        if (inner && typeof inner === "object") offers.push(offerFacts(inner));
      }
    }
  }
  const variants = asArray(node.hasVariant as Record<string, unknown>[]).filter((v) => v && typeof v === "object");
  for (const v of variants) {
    for (const o of asArray(v.offers as Record<string, unknown> | Record<string, unknown>[])) {
      if (o && typeof o === "object") offers.push(offerFacts(o));
    }
  }
  const variantGtin = variants.map((v) => textOf(v.gtin) ?? textOf(v.gtin13) ?? textOf(v.gtin12) ?? textOf(v.gtin14) ?? textOf(v.gtin8)).find(Boolean) ?? null;
  return {
    type,
    name: textOf(node.name),
    descriptionLength: clean(textOf(node.description)).length,
    imageCount: asArray(node.image as unknown[]).length,
    brand: textOf(node.brand),
    sku: textOf(node.sku) ?? variants.map((v) => textOf(v.sku)).find(Boolean) ?? null,
    gtin: textOf(node.gtin) ?? textOf(node.gtin13) ?? textOf(node.gtin12) ?? textOf(node.gtin14) ?? textOf(node.gtin8) ?? variantGtin,
    mpn: textOf(node.mpn),
    offers,
    hasAggregateRating: !!node.aggregateRating,
    hasReview: !!node.review,
    variantCount: variants.length,
  };
}

function orgFacts(node: Record<string, unknown>, type: string): OrganizationFacts {
  return {
    type,
    name: textOf(node.name),
    url: textOf(node.url),
    logo: !!node.logo,
    sameAs: asArray(node.sameAs as string[]).length,
    contact: !!(node.contactPoint || node.telephone || node.email),
    address: !!node.address,
  };
}

const NAV_SELECTOR = "header, nav, footer, [role=navigation], [role=banner], [role=contentinfo]";

export function extractHtml(html: string, pageUrl: string): Extraction {
  const $ = cheerio.load(html);
  const isHttps = pageUrl.startsWith("https:");

  // Only document titles: <title> inside inline SVG icons must not count.
  const titles = $("head > title").toArray().map((el) => clean($(el).text()));
  const metaDescriptions = $('meta[name="description" i]').toArray().map((el) => clean($(el).attr("content")));
  const metaRobots = $('meta[name="robots" i], meta[name="googlebot" i]').toArray().map((el) => clean($(el).attr("content")).toLowerCase());
  const canonicalRaw = $('link[rel~="canonical" i]').toArray().map((el) => clean($(el).attr("href")));
  const canonicals = canonicalRaw.map((h) => normalizeUrl(h, pageUrl) ?? h);
  const hreflang = $('link[rel~="alternate" i][hreflang]').toArray().map((el) => ({
    hreflang: clean($(el).attr("hreflang")),
    href: normalizeUrl(clean($(el).attr("href")), pageUrl) ?? clean($(el).attr("href")),
  }));

  const headings: { level: number; text: string }[] = [];
  $("h1, h2, h3, h4, h5, h6").each((_, el) => {
    if (headings.length >= MAX_HEADINGS) return;
    headings.push({ level: Number((el as { name: string }).name.slice(1)), text: clean($(el).text()).slice(0, 200) });
  });
  const h1s = headings.filter((h) => h.level === 1).map((h) => h.text);

  const social: Record<string, string> = {};
  $('meta[property^="og:"], meta[name^="twitter:"], meta[property^="product:"]').each((_, el) => {
    const k = $(el).attr("property") ?? $(el).attr("name");
    const v = clean($(el).attr("content"));
    if (k && !(k in social)) social[k] = v.slice(0, 500);
  });
  const ogPriceAmount = social["og:price:amount"] ?? social["product:price:amount"] ?? null;
  const ogPriceCurrency = social["og:price:currency"] ?? social["product:price:currency"] ?? null;

  // JSON-LD
  const jsonLd: JsonLdSummary = { blocks: 0, parseErrors: [], types: [], typeCounts: {}, raw: [] };
  const products: ProductFacts[] = [];
  const organizations: OrganizationFacts[] = [];
  let hasBreadcrumbList = false;
  let hasWebSite = false;
  let hasArticle = false;
  let rawBudget = MAX_JSONLD_RAW;
  $('script[type="application/ld+json" i]').each((i, el) => {
    jsonLd.blocks++;
    const text = $(el).text().trim();
    if (rawBudget > 0) {
      jsonLd.raw.push(text.slice(0, rawBudget));
      rawBudget -= text.length;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      jsonLd.parseErrors.push({ index: i, message: (err as Error).message.slice(0, 200), excerpt: text.slice(0, 160) });
      return;
    }
    const nodes: Record<string, unknown>[] = [];
    collectNodes(parsed, nodes);
    for (const node of nodes) {
      for (const t of typesOf(node)) {
        jsonLd.typeCounts[t] = (jsonLd.typeCounts[t] ?? 0) + 1;
        if (t === "Product" || t === "ProductGroup") {
          // Variants nested in a ProductGroup are reported through the group.
          products.push(productFacts(node, t));
        }
        if (t === "Organization" || t === "OnlineStore" || t === "Store" || t === "LocalBusiness" || t === "Corporation") {
          organizations.push(orgFacts(node, t));
        }
        if (t === "BreadcrumbList") hasBreadcrumbList = true;
        if (t === "WebSite") hasWebSite = true;
        if (t === "Article" || t === "BlogPosting" || t === "NewsArticle") hasArticle = true;
      }
    }
  });
  // Drop Product nodes that are variants of a ProductGroup in the same page.
  const groups = products.filter((p) => p.type === "ProductGroup");
  const topProducts = groups.length
    ? [...groups, ...products.filter((p) => p.type === "Product" && !groups.some((g) => g.variantCount > 0))]
    : products;
  jsonLd.types = Object.keys(jsonLd.typeCounts);

  const microdataTypes = [...new Set($("[itemtype]").toArray().map((el) => clean($(el).attr("itemtype")).replace(/^https?:\/\/schema\.org\//i, "")))].slice(0, 30);
  const rdfaTypes = [...new Set($("[typeof]").toArray().map((el) => clean($(el).attr("typeof"))))].slice(0, 30);

  // Images
  const mainRoot = $("main, #MainContent, [role=main]").first();
  const mainImgs = new Set(mainRoot.find("img").toArray());
  const mainScriptCount = mainRoot.length ? mainRoot.find("script").length : 0;
  const images: ImageRef[] = [];
  const allImgs = $("img").toArray();
  for (const el of allImgs) {
    if (images.length >= MAX_IMAGES) break;
    const $el = $(el);
    const rawSrc = $el.attr("src") ?? $el.attr("data-src") ?? ($el.attr("srcset") ?? "").split(/\s+/)[0] ?? "";
    if (!rawSrc || rawSrc.startsWith("data:")) continue;
    let src = rawSrc;
    try {
      src = new URL(rawSrc, pageUrl).toString();
    } catch { /* keep raw */ }
    images.push({
      src: src.slice(0, 500),
      alt: $el.attr("alt") === undefined ? null : clean($el.attr("alt")),
      width: $el.attr("width") ?? null,
      height: $el.attr("height") ?? null,
      loading: $el.attr("loading") ?? null,
      inMain: mainRoot.length ? mainImgs.has(el) : true,
    });
  }

  // Links — one entry per unique target; a link counts as contextual if any
  // occurrence is outside header/nav/footer.
  const linkMap = new Map<string, LinkRef>();
  let linkCount = 0;
  $("a[href]").each((_, el) => {
    const $el = $(el);
    const raw = ($el.attr("href") ?? "").trim();
    if (!raw || raw.startsWith("#") || /^(mailto|tel|javascript|sms|whatsapp):/i.test(raw)) return;
    const href = normalizeUrl(raw, pageUrl);
    if (!href) return;
    linkCount++;
    const navigational = $el.closest(NAV_SELECTOR).length > 0;
    const existing = linkMap.get(href);
    if (existing) {
      if (!navigational) existing.navigational = false;
      return;
    }
    if (linkMap.size >= MAX_LINKS) return;
    // Strip <noscript>/<script> so lazy-image fallbacks don't leak markup into anchor text.
    const textOnly = clean($el.clone().find("noscript, script, style, svg").remove().end().text());
    const anchor = textOnly || clean($el.attr("aria-label")) || clean($el.find("img").first().attr("alt"));
    linkMap.set(href, { href, anchor: anchor.slice(0, 200), rel: $el.attr("rel") ?? null, navigational });
  });
  const links = [...linkMap.values()];
  // Policy discoverability: Shopify policy pages or any page whose path/anchor
  // is about shipping/delivery or returns/refunds (themes often use /pages/...).
  const pageHost = (() => { try { return new URL(pageUrl).host; } catch { return ""; } })();
  const policyCandidates = links.filter((l) => {
    try { return new URL(l.href).host === pageHost; } catch { return false; }
  });
  const isShipping = (l: LinkRef) => /shipping-policy|ship|deliver/i.test(new URL(l.href).pathname) || /shipping|delivery/i.test(l.anchor);
  const isReturns = (l: LinkRef) => /refund-policy|refund|return|exchange|cancellation/i.test(new URL(l.href).pathname) || /refund|return|exchange|cancellation/i.test(l.anchor);
  const policyLinks = [...new Set(policyCandidates.filter((l) => isShipping(l) || isReturns(l) || /\/policies\//.test(new URL(l.href).pathname)).map((l) => new URL(l.href).pathname))].slice(0, 20);
  const policySignals = { shipping: policyCandidates.some(isShipping), returns: policyCandidates.some(isReturns) };

  // Mixed content (http resources on https page)
  const mixedContent: string[] = [];
  if (isHttps) {
    $("img[src], script[src], link[rel~=stylesheet][href], iframe[src], video[src], audio[src], source[src]").each((_, el) => {
      const v = $(el).attr("src") ?? $(el).attr("href") ?? "";
      if (/^http:\/\//i.test(v) && mixedContent.length < 20) mixedContent.push(v.slice(0, 300));
    });
  }

  // Shopify detection & theme
  const htmlText = html.length > 600_000 ? html.slice(0, 600_000) : html;
  let theme: Record<string, unknown> | null = null;
  const themeMatch = htmlText.match(/Shopify\.theme\s*=\s*(\{[^;]*?\})\s*;/);
  if (themeMatch) {
    try {
      theme = JSON.parse(themeMatch[1]) as Record<string, unknown>;
    } catch {
      theme = { raw: themeMatch[1].slice(0, 300) };
    }
  }
  const shopifyDetected = !!theme || /cdn\.shopify\.com|Shopify\.shop\s*=|shopify-section/i.test(htmlText);
  const passwordPage = $('form[action$="/password"]').length > 0 || /template-password|password-page/i.test($("body").attr("class") ?? "");

  // Main text (exclude chrome + non-content)
  const $main = cheerio.load(html);
  $main("script, style, noscript, template, svg, iframe").remove();
  const mainSel = $main("main, #MainContent, [role=main]").first();
  if (!mainSel.length) $main(NAV_SELECTOR).remove();
  const text = clean((mainSel.length ? mainSel : $main("body")).text());
  const words = text ? text.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)) : [];
  const contentHash = text ? createHash("sha256").update(text.toLowerCase()).digest("hex") : null;

  const soft404Signals: string[] = [];
  const firstTitle = titles[0] ?? "";
  if (/\b404\b|not found|page not found|no longer available|doesn.t exist/i.test(firstTitle)) soft404Signals.push(`title: "${firstTitle.slice(0, 80)}"`);
  if (h1s.some((h) => /\b404\b|not found|page not found/i.test(h))) soft404Signals.push(`h1: "${h1s[0].slice(0, 80)}"`);

  return {
    lang: $("html").attr("lang") ?? null,
    titles,
    metaDescriptions,
    metaRobots,
    canonicals,
    canonicalRaw,
    hreflang: hreflang.slice(0, 100),
    viewport: $('meta[name="viewport" i]').length > 0,
    headings,
    h1s,
    social,
    ogPrice: ogPriceAmount || ogPriceCurrency ? { amount: ogPriceAmount, currency: ogPriceCurrency } : null,
    jsonLd,
    microdataTypes,
    rdfaTypes,
    products: topProducts,
    organizations,
    hasBreadcrumbList,
    hasWebSite,
    hasArticle,
    images,
    imageCount: allImgs.length,
    links,
    linkCount,
    wordCount: words.length,
    contentHash,
    textExcerpt: text.slice(0, 300),
    mixedContent,
    shopify: { detected: shopifyDetected, theme },
    passwordPage,
    mainScriptCount,
    soft404Signals,
    policyLinks,
    policySignals,
  };
}

/** Parse robots directives from meta + X-Robots-Tag into a flat set. */
export function robotsDirectives(metaRobots: string[], xRobotsTag: string | undefined): Set<string> {
  const out = new Set<string>();
  const add = (s: string) =>
    s.split(",").map((d) => d.trim().toLowerCase()).filter(Boolean).forEach((d) => {
      // X-Robots-Tag may be prefixed with a bot name: "googlebot: noindex"
      const m = d.match(/^[a-z0-9_-]+:\s*(.+)$/);
      out.add(m && !/^(max-|unavailable_after)/.test(d) ? m[1] : d);
    });
  metaRobots.forEach(add);
  if (xRobotsTag) add(xRobotsTag);
  if (out.has("none")) {
    out.add("noindex");
    out.add("nofollow");
  }
  return out;
}
