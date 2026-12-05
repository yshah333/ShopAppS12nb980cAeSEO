import { describe, expect, it } from "vitest";
import { classifyShopifyPath, isExcludedPath, normalizeOrigin, normalizeUrl } from "../../app/crawler/url";

describe("normalizeUrl", () => {
  it("drops fragments, tracking params and default ports; lowercases host; sorts params", () => {
    expect(normalizeUrl("HTTPS://Shop.Example:443/Products/X?utm_source=a&variant=2&b=1#top")).toBe("https://shop.example/Products/X?b=1&variant=2");
  });
  it("keeps content-changing params (variants, pagination)", () => {
    expect(normalizeUrl("https://s.ex/collections/all?page=2")).toBe("https://s.ex/collections/all?page=2");
    expect(normalizeUrl("https://s.ex/products/a?variant=123")).toBe("https://s.ex/products/a?variant=123");
  });
  it("resolves relative URLs and rejects non-http schemes", () => {
    expect(normalizeUrl("../pages/a", "https://s.ex/products/b")).toBe("https://s.ex/pages/a");
    expect(normalizeUrl("mailto:a@b.c")).toBeNull();
    expect(normalizeUrl("javascript:void(0)")).toBeNull();
  });
  it("normalizes origins from bare domains", () => {
    expect(normalizeOrigin("weflowers.example")).toBe("https://weflowers.example");
    expect(normalizeOrigin("http://127.0.0.1:4173/x")).toBe("http://127.0.0.1:4173");
  });
});

describe("Shopify page types", () => {
  it.each([
    ["/", "home", null],
    ["/products/rose", "product", null],
    ["/collections/roses/products/rose", "product", null],
    ["/collections/roses", "collection", null],
    ["/collections/roses/red", "collection_tag", null],
    ["/collections", "collection_list", null],
    ["/pages/about", "page", null],
    ["/blogs/news/spring", "article", null],
    ["/blogs/news", "blog", null],
    ["/blogs/news/tagged/care", "blog", null],
    ["/policies/refund-policy", "policy", null],
    ["/fr/products/rose", "product", "fr"],
    ["/en-ca/collections/all", "collection", "en-ca"],
    ["/fr", "home", "fr"],
  ])("%s -> %s", (path, type, locale) => {
    const r = classifyShopifyPath(path);
    expect(r.pageType).toBe(type);
    expect(r.locale).toBe(locale);
  });
  it("excludes private, transactional and faceted routes", () => {
    expect(isExcludedPath("/cart", "")).toBeTruthy();
    expect(isExcludedPath("/fr/checkout", "")).toBeTruthy();
    expect(isExcludedPath("/collections/all", "?sort_by=price")).toBeTruthy();
    expect(isExcludedPath("/collections/a+b", "")).toBeTruthy();
    expect(isExcludedPath("/products/x", "")).toBeNull();
    expect(isExcludedPath("/cdn-cgi/l/email-protection", "")).toBe("cdn_service_route");
    expect(isExcludedPath("/cdn/shop/products/a_1400x.jpg", "?v=1")).toBe("non_html_resource");
    expect(isExcludedPath("/agents.md", "")).toBe("non_html_resource");
    expect(isExcludedPath("/customer_authentication/redirect", "?locale=en")).toBeTruthy();
  });
});
