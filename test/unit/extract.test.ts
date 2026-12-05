import { describe, expect, it } from "vitest";
import { extractHtml, robotsDirectives } from "../../app/crawler/extract";
import { evaluatePage } from "../../app/crawler/rules/page-rules";
import { parseSitemap } from "../../app/crawler/sitemap";

const HTML = `<!doctype html><html lang="en"><head>
<title>Rose Bouquet | Shop</title>
<meta name="description" content="Fresh roses.">
<link rel="canonical" href="/products/rose">
<meta property="og:price:amount" content="199.00"><meta property="og:price:currency" content="AED">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"ProductGroup","name":"Rose","description":"Red roses","image":["a.jpg"],"brand":{"@type":"Brand","name":"Shop"},"hasVariant":[{"@type":"Product","sku":"R1","offers":{"@type":"Offer","price":"199.00","priceCurrency":"AED","availability":"https://schema.org/InStock"}}]},{"@type":"Organization","name":"Shop"}]}</script>
<script type="application/ld+json">{ broken json </script>
</head><body>
<header><nav><a href="/collections/all">All</a></nav><svg><title>icon</title></svg></header>
<main id="MainContent"><h1>Rose</h1><h3>Care</h3>
<img src="/a.jpg" alt="Red roses" width="10" height="10"><img src="/b.jpg"><img src="/c.jpg" alt="">
<a href="/collections/all">All again</a><a href="https://other.example/x?utm_source=a">Ext</a><a href="mailto:x@y.z">Mail</a>
<p>Twelve red roses hand tied.</p></main>
<footer><a href="/policies/shipping-policy">Shipping</a></footer>
</body></html>`;

describe("extractHtml", () => {
  const x = extractHtml(HTML, "https://shop.example/products/rose");
  it("extracts document metadata and ignores SVG titles", () => {
    expect(x.titles).toEqual(["Rose Bouquet | Shop"]);
    expect(x.canonicals).toEqual(["https://shop.example/products/rose"]);
    expect(x.h1s).toEqual(["Rose"]);
    expect(x.lang).toBe("en");
  });
  it("parses JSON-LD graphs, ProductGroup variants and reports parse errors", () => {
    expect(x.jsonLd.blocks).toBe(2);
    expect(x.jsonLd.parseErrors).toHaveLength(1);
    expect(x.products).toHaveLength(1);
    expect(x.products[0].type).toBe("ProductGroup");
    expect(x.products[0].offers[0].price).toBe("199.00");
    expect(x.products[0].sku).toBe("R1");
    expect(x.organizations[0].name).toBe("Shop");
  });
  it("distinguishes missing alt from decorative empty alt", () => {
    expect(x.images.map((i) => i.alt)).toEqual(["Red roses", null, ""]);
  });
  it("dedupes links, marks contextual vs navigational, strips tracking and skips mailto", () => {
    const all = x.links.find((l) => l.href === "https://shop.example/collections/all")!;
    expect(all.navigational).toBe(false); // also linked from main
    expect(x.links.some((l) => l.href === "https://other.example/x")).toBe(true);
    expect(x.links.some((l) => l.href.startsWith("mailto"))).toBe(false);
    expect(x.policyLinks).toEqual(["/policies/shipping-policy"]);
    expect(x.policySignals).toEqual({ shipping: true, returns: false });
  });
  it("evaluates page rules with evidence", () => {
    const { checks, indexability } = evaluatePage({
      url: "https://shop.example/products/rose", pageType: "product", status: 200, finalUrl: "https://shop.example/products/rose", chain: [], timingMs: 100,
      contentType: "text/html", isHtml: true, extraction: x, directives: new Set(), inSitemap: true, robotsAllowed: true, botAccess: [],
    });
    expect(indexability).toBe("eligible");
    const byId = Object.fromEntries(checks.map((c) => [c.ruleId, c]));
    expect(byId["SD-JSONLD-INVALID"].status).toBe("fail");
    expect(byId["ONP-HEADING-SKIP"].status).toBe("fail");
    expect(byId["IMG-ALT-MISSING"].status).toBe("partial");
    expect(byId["GEO-EVIDENCE-PRICE"].status).toBe("pass");
    expect(byId["ONP-DESC-LENGTH"].status).toBe("fail");
  });
});

describe("anchors and policy pages", () => {
  it("ignores noscript markup in anchors and detects /pages/ policy links by path or text", () => {
    const x = extractHtml(`<html><body><main><a href="/blogs/a"><noscript><img src="/x.jpg" alt="Alt text"></noscript><img src="/x.jpg" alt="Alt text"></a></main>
      <footer><a href="/pages/shipping">Shipping &amp; Delivery</a><a href="/pages/cancellation-refund">Cancellation &amp; Refund</a></footer></body></html>`, "https://s.ex/");
    expect(x.links.find((l) => l.href.endsWith("/blogs/a"))?.anchor).toBe("Alt text");
    expect(x.policySignals).toEqual({ shipping: true, returns: true });
  });
});

describe("robots directives", () => {
  it("merges meta robots and X-Robots-Tag incl. bot-prefixed values and none", () => {
    expect([...robotsDirectives(["noindex, follow"], undefined)]).toContain("noindex");
    expect(robotsDirectives([], "googlebot: noindex").has("noindex")).toBe(true);
    expect(robotsDirectives(["none"], undefined).has("nofollow")).toBe(true);
  });
});

describe("sitemaps", () => {
  it("parses indexes and urlsets with hreflang alternates", () => {
    const idx = parseSitemap(`<?xml version="1.0"?><sitemapindex><sitemap><loc>https://s.ex/sitemap_products_1.xml</loc></sitemap></sitemapindex>`);
    expect(idx.kind).toBe("index");
    expect(idx.sitemaps).toEqual(["https://s.ex/sitemap_products_1.xml"]);
    const set = parseSitemap(`<urlset xmlns:xhtml="http://www.w3.org/1999/xhtml"><url><loc>https://s.ex/products/a</loc><lastmod>2026-01-01</lastmod><xhtml:link rel="alternate" hreflang="fr" href="https://s.ex/fr/products/a"/></url></urlset>`);
    expect(set.urls[0].loc).toBe("https://s.ex/products/a");
    expect(set.urls[0].alternates?.[0].hreflang).toBe("fr");
    expect(parseSitemap("<html></html>").kind).toBe("invalid");
  });
});
