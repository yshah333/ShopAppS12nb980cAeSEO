/**
 * XML sitemap parsing (I06, 04.04). Handles sitemap indexes and urlsets.
 */
import * as cheerio from "cheerio";

export interface ParsedSitemap {
  kind: "index" | "urlset" | "invalid";
  sitemaps: string[];
  urls: { loc: string; lastmod?: string; alternates?: { hreflang: string; href: string }[] }[];
  error?: string;
}

export function parseSitemap(xml: string): ParsedSitemap {
  if (!xml || !/<(sitemapindex|urlset)\b/i.test(xml)) {
    return { kind: "invalid", sitemaps: [], urls: [], error: "Not a sitemap index or urlset document" };
  }
  const $ = cheerio.load(xml, { xml: { xmlMode: true } });
  const sitemaps: string[] = [];
  const urls: ParsedSitemap["urls"] = [];
  $("sitemapindex > sitemap > loc").each((_, el) => {
    const loc = $(el).text().trim();
    if (loc) sitemaps.push(loc);
  });
  $("urlset > url").each((_, el) => {
    const loc = $(el).children("loc").first().text().trim();
    if (!loc) return;
    const lastmod = $(el).children("lastmod").first().text().trim() || undefined;
    const alternates: { hreflang: string; href: string }[] = [];
    $(el)
      .children()
      .filter((_, c) => (c as { name?: string }).name === "xhtml:link")
      .each((_, c) => {
        const hreflang = $(c).attr("hreflang");
        const href = $(c).attr("href");
        if (hreflang && href) alternates.push({ hreflang, href });
      });
    urls.push({ loc, lastmod, ...(alternates.length ? { alternates } : {}) });
  });
  const kind = /<sitemapindex\b/i.test(xml) ? "index" : "urlset";
  return { kind, sitemaps, urls };
}
