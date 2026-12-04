/**
 * Fixture "Shopify-like" storefront for crawler acceptance tests (02.05) and
 * local UI development. NOT production data — it exists only so the crawler
 * can be verified without touching a live store.
 *
 * Seeded defects: redirect loop, redirect chain, 404 link, canonical pointing
 * at a redirect, multiple canonicals, robots-blocked sitemap URL, duplicate
 * titles, JS-only content, orphan product, noindex-in-sitemap, soft 404,
 * invalid JSON-LD, price mismatch, missing alt text, hreflang without return
 * link, blocked AI retrieval bot, slow page, external broken link.
 *
 * Run standalone: `npm run fixture:store` (port 4173 by default).
 */
import http from "node:http";
import type { AddressInfo } from "node:net";

export interface FixtureState {
  fixed: boolean; // when true, the duplicate-title defect is remediated
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

function layout(o: {
  origin: string;
  path: string;
  title: string;
  description?: string;
  h1?: string;
  body: string;
  canonical?: string | string[] | null;
  jsonLd?: (string | object)[];
  head?: string;
  lang?: string;
  og?: Record<string, string>;
}) {
  const canonicals = o.canonical === null ? [] : Array.isArray(o.canonical) ? o.canonical : [o.canonical ?? `${o.origin}${o.path}`];
  const ld = (o.jsonLd ?? []).map((j) => `<script type="application/ld+json">${typeof j === "string" ? j : JSON.stringify(j)}</script>`).join("\n");
  const og = Object.entries(o.og ?? { "og:title": o.title, "og:description": o.description ?? "", "og:image": `${o.origin}/cdn/og.jpg`, "og:url": `${o.origin}${o.path}` })
    .map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`)
    .join("\n");
  return `<!doctype html>
<html lang="${o.lang ?? "en"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(o.title)}</title>
${o.description ? `<meta name="description" content="${esc(o.description)}">` : ""}
${canonicals.map((c) => `<link rel="canonical" href="${c}">`).join("\n")}
${og}
${o.head ?? ""}
<script>var Shopify = Shopify || {}; Shopify.shop = "fixture-flowers.myshopify.com"; Shopify.theme = {"name":"Dawn","id":1234567,"schema_name":"Dawn","schema_version":"15.2.0","theme_store_id":887,"role":"main"};</script>
${ld}
</head>
<body class="template-${o.path === "/" ? "index" : "page"}">
<header><a href="/">Fixture Flowers<svg><title>logo</title></svg></a>
<nav><a href="/collections/bouquets">Bouquets</a> <a href="/collections/all">Shop all</a> <a href="/pages/about">About</a> <a href="/blogs/news">Journal</a></nav></header>
<main id="MainContent">
${o.h1 === undefined ? "" : `<h1>${esc(o.h1)}</h1>`}
${o.body}
</main>
<footer><a href="/policies/shipping-policy">Shipping policy</a> <a href="/policies/refund-policy">Refund policy</a> <a href="/pages/contact">Contact</a></footer>
</body></html>`;
}

const org = (origin: string) => ({
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Fixture Flowers",
  url: origin,
  logo: `${origin}/cdn/logo.png`,
  sameAs: ["https://www.instagram.com/fixtureflowers"],
});
const website = (origin: string) => ({ "@context": "https://schema.org", "@type": "WebSite", name: "Fixture Flowers", url: origin });

function product(origin: string, handle: string, name: string, price: string, extra: Record<string, unknown> = {}) {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name,
    description: `${name} — hand-tied seasonal flowers delivered same day.`,
    image: [`${origin}/cdn/${handle}.jpg`],
    brand: { "@type": "Brand", name: "Fixture Flowers" },
    sku: `SKU-${handle.toUpperCase()}`,
    offers: { "@type": "Offer", price, priceCurrency: "AED", availability: "https://schema.org/InStock", url: `${origin}/products/${handle}` },
    ...extra,
  };
}

const breadcrumb = (origin: string, name: string, path: string) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: origin },
    { "@type": "ListItem", position: 2, name, item: `${origin}${path}` },
  ],
});

function productPage(origin: string, path: string, handle: string, title: string, name: string, price: string, opts: { ogPrice?: string; schema?: boolean; altMissing?: boolean; jsOnly?: boolean } = {}) {
  const img = opts.altMissing
    ? `<img src="/cdn/${handle}-1.jpg" width="800" height="800"><img src="/cdn/${handle}-2.jpg">`
    : `<img src="/cdn/${handle}.jpg" alt="${esc(name)} arranged in a vase" width="800" height="800" loading="eager">`;
  const body = opts.jsOnly
    ? `<div id="product-root"></div><script>document.getElementById('product-root').innerHTML = '<h2>${name}</h2><p>' + 'Lush peonies in blush pink, hand-tied by our florists every morning and delivered across the city the same day. '.repeat(6) + '</p>';</script>`
    : `${img}<p>${name} is hand-tied by our florists every morning with seasonal stems and delivered across the city the same day. Each bouquet includes care instructions and a handwritten card.</p><p><a href="/collections/bouquets">Back to bouquets</a></p>`;
  return layout({
    origin,
    path,
    title,
    description: `${name} delivered same day. Fresh seasonal flowers, hand-tied by expert florists, with a handwritten card.`,
    h1: name,
    body,
    canonical: `${origin}/products/${handle}`,
    jsonLd: opts.schema === false ? [] : [product(origin, handle, name, price), breadcrumb(origin, name, path)],
    og: {
      "og:title": title,
      "og:description": `${name} delivered same day.`,
      "og:image": `${origin}/cdn/${handle}.jpg`,
      "og:url": `${origin}/products/${handle}`,
      "og:type": "product",
      "og:price:amount": opts.ogPrice ?? price,
      "og:price:currency": "AED",
    },
  });
}

export function createFixtureHandler(state: FixtureState) {
  return (req: http.IncomingMessage, res: http.ServerResponse) => {
    const host = req.headers.host ?? "127.0.0.1";
    const origin = `http://${host}`;
    const url = new URL(req.url ?? "/", origin);
    const p = url.pathname;
    const send = (status: number, body: string, type = "text/html; charset=utf-8", headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": type, ...headers });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    const redirect = (to: string, status = 301) => send(status, "", "text/html", { location: to });

    // External host simulation: requests addressed to "localhost" are "another site".
    if (host.startsWith("localhost")) {
      if (p === "/external-ok") return send(200, "<html><title>ok</title></html>");
      return send(404, "<html><title>Not found</title></html>");
    }

    switch (p) {
      case "/robots.txt":
        return send(200, `# Fixture robots.txt (Shopify-style)
User-agent: *
Disallow: /cart
Disallow: /checkout
Disallow: /account
Disallow: /search
Disallow: /collections/*sort_by*
Disallow: /pages/private-wholesale

User-agent: GPTBot
Disallow: /

User-agent: PerplexityBot
Disallow: /

Sitemap: ${origin}/sitemap.xml
`, "text/plain; charset=utf-8");
      case "/sitemap.xml":
        return send(200, `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<sitemap><loc>${origin}/sitemap_products_1.xml</loc></sitemap>
<sitemap><loc>${origin}/sitemap_collections_1.xml</loc></sitemap>
<sitemap><loc>${origin}/sitemap_pages_1.xml</loc></sitemap>
<sitemap><loc>${origin}/sitemap_blogs_1.xml</loc></sitemap>
</sitemapindex>`, "application/xml");
      case "/sitemap_products_1.xml":
        return send(200, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${["rose-bouquet", "lily-vase", "lily-vase-large", "orphan-orchid", "js-only-peony", "price-mismatch", "no-schema"].map((h) => `<url><loc>${origin}/products/${h}</loc><lastmod>2026-11-20</lastmod></url>`).join("\n")}
</urlset>`, "application/xml");
      case "/sitemap_collections_1.xml":
        return send(200, `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin}/collections/bouquets</loc></url><url><loc>${origin}/collections/all</loc></url></urlset>`, "application/xml");
      case "/sitemap_pages_1.xml":
        return send(200, `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${["about", "contact", "private-wholesale", "hidden-in-sitemap", "canonical-conflict", "multi-canonical"].map((h) => `<url><loc>${origin}/pages/${h}</loc></url>`).join("")}<url><loc>${origin}/</loc></url></urlset>`, "application/xml");
      case "/sitemap_blogs_1.xml":
        return send(200, `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin}/blogs/news/spring-care</loc></url></urlset>`, "application/xml");
      case "/llms.txt":
        return send(200, `# Fixture Flowers\n\n> Same-day flower delivery.\n\n## Collections\n- [Bouquets](${origin}/collections/bouquets)\n- [Shop all](${origin}/collections/all)\n`, "text/plain; charset=utf-8");
      case "/":
        return send(200, layout({
          origin, path: "/", title: "Fixture Flowers | Same-day flower delivery",
          description: "Order fresh bouquets online with same-day delivery. Hand-tied by expert florists, delivered with a handwritten card.",
          h1: "Fresh flowers, delivered today",
          head: `<link rel="alternate" hreflang="en" href="${origin}/"><link rel="alternate" hreflang="fr" href="${origin}/fr"><link rel="alternate" hreflang="x-default" href="${origin}/">`,
          jsonLd: [org(origin), website(origin)],
          body: `<img src="/cdn/hero.jpg" alt="Seasonal bouquet" width="1600" height="900">
<p>Discover our best sellers: <a href="/products/rose-bouquet">Rose bouquet</a>, <a href="/products/lily-vase">Lily vase</a>, <a href="/products/js-only-peony">Peony</a>, <a href="/products/price-mismatch">Sunflower jar</a>, <a href="/products/no-schema">Carnation bunch</a>.</p>
<p>Old links: <a href="/products/discontinued-daisy">Daisy (discontinued)</a> · <a href="/pages/loop-a">Loop</a> · <a href="/collections/old-sale">Sale</a> · <a href="/pages/gone">Gone</a> · <a href="/pages/slow">Care guide</a></p>
<p>Partners: <a href="http://localhost:${url.port}/external-dead">Florist association</a> · <a href="http://localhost:${url.port}/external-ok">Press</a></p>
<p><a href="/fr">Français</a> · <a href="/pages/canonical-conflict">Our story</a> · <a href="/pages/multi-canonical">Gifting</a> · <a href="/pages/hidden-in-sitemap">Wholesale info</a></p>`,
        }));
      case "/fr":
        // hreflang without a return link to "/" (INTL-HREFLANG-RETURN on "/")
        return send(200, layout({
          origin, path: "/fr", lang: "fr", title: "Fixture Flowers | Livraison de fleurs le jour même",
          description: "Commandez des bouquets frais en ligne avec livraison le jour même, composés à la main par nos fleuristes.",
          h1: "Des fleurs fraîches, livrées aujourd'hui",
          head: `<link rel="alternate" hreflang="fr" href="${origin}/fr">`,
          jsonLd: [org(origin)],
          body: `<p>Nos fleuristes composent chaque bouquet à la main chaque matin avec des fleurs de saison, livrées le jour même.</p>`,
        }));
      case "/collections/bouquets":
        return send(200, layout({
          origin, path: p, title: "Bouquets | Fixture Flowers", description: "Hand-tied bouquets for every occasion — roses, lilies, peonies and seasonal mixes with same-day delivery.",
          h1: "Bouquets", jsonLd: [breadcrumb(origin, "Bouquets", p)],
          body: `<ul><li><a href="/collections/bouquets/products/rose-bouquet">Rose bouquet</a></li><li><a href="/products/lily-vase">Lily vase</a></li><li><a href="/products/lily-vase-large">Lily vase large</a></li><li><a href="/products/js-only-peony">Peony</a></li></ul><p>Every bouquet in this collection is hand-tied by our florists and delivered with care instructions.</p>`,
        }));
      case "/collections/all":
        return send(200, layout({
          origin, path: p, title: "All products | Fixture Flowers", description: "Browse every bouquet, vase and gift from Fixture Flowers with same-day delivery across the city.",
          h1: "Shop all", jsonLd: [breadcrumb(origin, "Shop all", p)],
          body: `<ul><li><a href="/products/rose-bouquet">Rose bouquet</a></li><li><a href="/products/price-mismatch">Sunflower jar</a></li><li><a href="/products/no-schema">Carnation bunch</a></li></ul><p>The full catalog of fresh flowers and gifts.</p>`,
        }));
      case "/collections/old-sale":
        return redirect("/collections/sale-2023");
      case "/collections/sale-2023":
        return redirect("/collections/sale");
      case "/collections/sale":
        return send(200, layout({ origin, path: p, title: "Sale | Fixture Flowers", description: "Seasonal offers on bouquets and gifts, updated weekly with same-day delivery included.", h1: "Sale", jsonLd: [breadcrumb(origin, "Sale", p)], body: `<p>Seasonal offers on selected bouquets and gifts.</p>` }));
      case "/products/rose-bouquet":
      case "/collections/bouquets/products/rose-bouquet":
        return send(200, productPage(origin, p, "rose-bouquet", "Rose Bouquet | Fixture Flowers", "Rose Bouquet", "199.00"));
      case "/products/lily-vase":
        return send(200, productPage(origin, p, "lily-vase", "Lily Vase | Fixture Flowers", "Lily Vase", "149.00"));
      case "/products/lily-vase-large":
        return send(200, productPage(origin, p, "lily-vase-large", state.fixed ? "Large Lily Vase | Fixture Flowers" : "Lily Vase | Fixture Flowers", "Lily Vase Large", "249.00"));
      case "/products/orphan-orchid":
        return send(200, productPage(origin, p, "orphan-orchid", "Orchid Pot | Fixture Flowers", "Orchid Pot", "179.00"));
      case "/products/js-only-peony":
        return send(200, productPage(origin, p, "js-only-peony", "Peony Bouquet | Fixture Flowers", "Peony Bouquet", "229.00", { jsOnly: true }));
      case "/products/price-mismatch":
        return send(200, productPage(origin, p, "price-mismatch", "Sunflower Jar | Fixture Flowers", "Sunflower Jar", "50.00", { ogPrice: "45.00" }));
      case "/products/no-schema":
        return send(200, productPage(origin, p, "no-schema", "Carnation Bunch | Fixture Flowers", "Carnation Bunch", "99.00", { schema: false, altMissing: true }));
      case "/pages/about":
        return send(200, layout({ origin, path: p, title: "About us | Fixture Flowers", description: "Fixture Flowers is an independent florist delivering hand-tied bouquets across the city since 2014.", h1: "About us", body: `<p>We are an independent florist delivering hand-tied bouquets across the city since 2014. Our florists source seasonal stems from local growers.</p><h3>Our values</h3><p>Seasonal, local, and delivered with care.</p>` }));
      case "/pages/contact":
        return send(200, layout({ origin, path: p, title: "Contact | Fixture Flowers", description: "Contact Fixture Flowers by phone, email or WhatsApp for orders, corporate gifting and delivery questions.", h1: "Contact", body: `<p>Call us or send a message for orders and delivery questions.</p>` }));
      case "/pages/private-wholesale":
        return send(200, layout({ origin, path: p, title: "Wholesale | Fixture Flowers", description: "Wholesale", h1: "Wholesale", body: "<p>Trade accounts.</p>" }));
      case "/pages/hidden-in-sitemap":
        return send(200, layout({ origin, path: p, title: "Wholesale information | Fixture Flowers", description: "Information for wholesale partners and corporate accounts of Fixture Flowers.", h1: "Wholesale information", head: `<meta name="robots" content="noindex">`, body: "<p>Contact our team for trade pricing.</p>" }));
      case "/pages/canonical-conflict":
        return send(200, layout({ origin, path: p, title: "Our story | Fixture Flowers", description: "How Fixture Flowers started as a weekend market stall and became the city's favourite florist.", h1: "Our story", canonical: `${origin}/pages/old-about`, body: "<p>We began as a weekend market stall.</p>" }));
      case "/pages/old-about":
        return redirect("/pages/about");
      case "/pages/multi-canonical":
        return send(200, layout({ origin, path: p, title: "Gifting | Fixture Flowers", description: "Corporate and personal gifting with flowers, chocolates and handwritten cards, delivered same day.", h1: "Gifting", canonical: [`${origin}/pages/multi-canonical`, `${origin}/pages/gifts`], body: "<p>Gift ideas for every occasion.</p>" }));
      case "/pages/loop-a":
        return redirect("/pages/loop-b");
      case "/pages/loop-b":
        return redirect("/pages/loop-a");
      case "/pages/gone":
        return send(200, layout({ origin, path: p, title: "Page not found | Fixture Flowers", description: "The page you were looking for does not exist.", h1: "Page not found", body: "<p>Sorry, this page does not exist.</p>" }));
      case "/pages/slow":
        setTimeout(() => send(200, layout({ origin, path: p, title: "Flower care guide | Fixture Flowers", description: "How to keep your bouquet fresh for longer: water, trimming and placement tips from our florists.", h1: "Flower care guide", body: "<p>Trim stems at an angle and change water every two days.</p>" })), 1200);
        return;
      case "/blogs/news":
        return send(200, layout({ origin, path: p, title: "Journal | Fixture Flowers", description: "Flower care tips, seasonal guides and stories from the Fixture Flowers studio.", h1: "Journal", jsonLd: ['{"@context":"https://schema.org","@type":"Blog","name":"Journal",}'], body: `<a href="/blogs/news/spring-care">Spring flower care</a>` }));
      case "/blogs/news/spring-care":
        return send(200, layout({ origin, path: p, title: "Spring flower care tips | Fixture Flowers Journal", description: "Our florists share how to care for tulips, ranunculus and other spring flowers so they last longer.", h1: "Spring flower care", jsonLd: [{ "@context": "https://schema.org", "@type": "BlogPosting", headline: "Spring flower care", author: { "@type": "Person", name: "Studio team" }, datePublished: "2026-03-01" }], body: "<p>Tulips keep growing in the vase, so trim them often.</p>" }));
      case "/policies/shipping-policy":
      case "/policies/refund-policy":
        return send(200, layout({ origin, path: p, title: `${p.includes("shipping") ? "Shipping" : "Refund"} policy | Fixture Flowers`, description: "Store policy for orders placed with Fixture Flowers, covering delivery windows and returns.", h1: p.includes("shipping") ? "Shipping policy" : "Refund policy", body: "<p>Policy text.</p>" }));
      default:
        return send(404, layout({ origin, path: p, title: "404 Not Found | Fixture Flowers", description: "Page not found", h1: "404 Page not found", body: "<p>The page you requested does not exist.</p>" }));
    }
  };
}

export async function startFixtureStore(port = 0, state: FixtureState = { fixed: false }) {
  const server = http.createServer(createFixtureHandler(state));
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const actual = (server.address() as AddressInfo).port;
  return {
    origin: `http://127.0.0.1:${actual}`,
    port: actual,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.FIXTURE_PORT ?? 4173);
  startFixtureStore(port).then((s) => console.log(`Fixture store (TEST DATA) listening on ${s.origin}`));
}
