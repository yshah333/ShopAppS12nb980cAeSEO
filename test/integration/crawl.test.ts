/**
 * Acceptance 02.05: fixture with redirect loop, 404, canonical conflict, blocked
 * URL, duplicated title, JS-only content and orphan product produces matching
 * evidence; a cancelled run resumes without duplicate issue creation; issues
 * resolve only when a re-scan verifies the fix (02.04).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { setupTestDb } from "./helpers";
import { startFixtureStore } from "../fixtures/store-server";
import { runCrawl } from "../../app/crawler/engine";
import { createRenderer, type Renderer } from "../../app/crawler/renderer";
import { DEFAULT_CRAWL_CONFIG } from "../../app/crawler/config";
import { crawlRuns, crawlUrls, issues, pageSnapshots, scoreSnapshots, shops, sites, linkEdges } from "../../app/db/schema";
import { RULES_VERSION } from "../../app/crawler/rules/registry";
import { SCORING_VERSION } from "../../app/crawler/scoring";

let ctx: Awaited<ReturnType<typeof setupTestDb>>;
let store: Awaited<ReturnType<typeof startFixtureStore>>;
let renderer: Renderer | null = null;
let shopId = "";
let siteId = "";

const deps = () => ({ db: ctx.db, userAgent: "SEOGEOAuditBot/test", allowPrivateHosts: true, renderer });

async function newRun(config: Partial<typeof DEFAULT_CRAWL_CONFIG> = {}) {
  const [run] = await ctx.db.insert(crawlRuns).values({
    shopId, siteId, config: { ...DEFAULT_CRAWL_CONFIG, requestsPerSecond: 10, concurrency: 4, ...config }, rulesVersion: RULES_VERSION, scoringVersion: SCORING_VERSION,
  }).returning();
  return run;
}

async function openIssues(ruleId: string) {
  return ctx.db.select().from(issues).where(and(eq(issues.shopId, shopId), eq(issues.ruleId, ruleId), eq(issues.state, "OPEN")));
}

beforeAll(async () => {
  ctx = await setupTestDb();
  store = await startFixtureStore();
  renderer = await createRenderer({ executablePath: process.env.RENDER_BROWSER_PATH ?? "/usr/bin/google-chrome", allowPrivateHosts: true, userAgent: "SEOGEOAuditBot/test" });
  const [shop] = await ctx.db.insert(shops).values({ domain: "fixture.test", installState: "DEV_STANDALONE" }).returning();
  shopId = shop.id;
  const [site] = await ctx.db.insert(sites).values({ shopId, origin: store.origin, verification: "DEV_FIXTURE" }).returning();
  siteId = site.id;
});

afterAll(async () => {
  await renderer?.close();
  await store?.close();
  await ctx?.pool.end();
});

describe("crawl engine against fixture store", () => {
  let runId = "";

  it("completes a full crawl and records preflight evidence", async () => {
    const run = await newRun();
    runId = run.id;
    await runCrawl(run.id, deps());
    const [done] = await ctx.db.select().from(crawlRuns).where(eq(crawlRuns.id, run.id));
    expect(["COMPLETED", "PARTIAL"]).toContain(done.status);
    expect(done.urlsFetched).toBeGreaterThan(15);
    const robots = done.robotsTxt as { status: number; sitemaps: string[] };
    expect(robots.status).toBe(200);
    expect(robots.sitemaps[0]).toContain("/sitemap.xml");
    const files = done.discoveryFiles as { path: string; present: boolean }[];
    expect(files.find((f) => f.path === "/llms.txt")?.present).toBe(true);
    expect(files.find((f) => f.path === "/agents.md")?.present).toBe(false);
    const access = done.aiCrawlerAccess as { bots: { token: string; allowedAll: boolean }[] };
    expect(access.bots.find((b) => b.token === "GPTBot")?.allowedAll).toBe(false);
    expect(access.bots.find((b) => b.token === "OAI-SearchBot")?.allowedAll).toBe(true);
    expect((done.siteFacts as { theme: { name: string } }).theme.name).toBe("Dawn");
  });

  it("detects the redirect loop with the hop chain as evidence", async () => {
    const [i] = await openIssues("TECH-REDIRECT-LOOP");
    expect(i.url).toContain("/pages/loop-a");
    expect(i.observed).toContain("loop-b");
  });

  it("detects a redirect chain", async () => {
    const list = await openIssues("TECH-REDIRECT-CHAIN");
    expect(list.map((i) => i.url).some((u) => u.endsWith("/collections/old-sale"))).toBe(true);
  });

  it("reports the 404 target and the broken link with its source anchor", async () => {
    const status = await openIssues("TECH-HTTP-STATUS");
    expect(status.some((i) => i.url.endsWith("/products/discontinued-daisy") && i.observed === "HTTP 404")).toBe(true);
    const broken = await openIssues("LNK-BROKEN-INTERNAL");
    const home = broken.find((i) => i.url === `${store.origin}/`);
    expect(home).toBeTruthy();
    const links = (home!.evidence as { links: { target: string; anchor: string }[] }).links;
    expect(links.some((l) => l.target.endsWith("/products/discontinued-daisy") && l.anchor.includes("Daisy"))).toBe(true);
  });

  it("flags external broken links but not working ones", async () => {
    const ext = await openIssues("LNK-BROKEN-EXTERNAL");
    const ev = ext[0]?.evidence as { links: { target: string }[] };
    expect(ev.links.some((l) => l.target.includes("external-dead"))).toBe(true);
    expect(ev.links.some((l) => l.target.includes("external-ok"))).toBe(false);
  });

  it("flags canonical pointing at a redirect and multiple canonicals", async () => {
    const target = await openIssues("IDX-CANONICAL-TARGET");
    expect(target.some((i) => i.url.endsWith("/pages/canonical-conflict") && i.observed?.includes("redirect"))).toBe(true);
    const multi = await openIssues("IDX-CANONICAL-MULTIPLE");
    expect(multi.some((i) => i.url.endsWith("/pages/multi-canonical"))).toBe(true);
  });

  it("records the robots-blocked sitemap URL without fetching it", async () => {
    const blocked = await openIssues("IDX-ROBOTS-BLOCKED-SITEMAP");
    expect(blocked.some((i) => i.url.endsWith("/pages/private-wholesale"))).toBe(true);
    const [u] = await ctx.db.select().from(crawlUrls).where(and(eq(crawlUrls.runId, runId), eq(crawlUrls.normalizedUrl, `${store.origin}/pages/private-wholesale`)));
    expect(u.skipReason).toBe("robots_disallowed");
  });

  it("flags the duplicated title on both product pages", async () => {
    const dup = await openIssues("ONP-TITLE-DUPLICATE");
    const urls = dup.map((i) => i.url);
    expect(urls.some((u) => u.endsWith("/products/lily-vase"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/products/lily-vase-large"))).toBe(true);
    // Collection-scoped product URL canonicalizes to /products/rose-bouquet → not a duplicate.
    expect(urls.some((u) => u.includes("rose-bouquet"))).toBe(false);
  });

  it("detects JS-only content via rendered-DOM comparison", async () => {
    if (!renderer) return; // renderer optional in environments without Chromium
    const js = await openIssues("GEO-ANSWER-SERVER-CONTENT");
    expect(js.some((i) => i.url.endsWith("/products/js-only-peony"))).toBe(true);
  });

  it("flags the orphan product (sitemap only, never linked)", async () => {
    const orphans = await openIssues("LNK-ORPHAN");
    expect(orphans.some((i) => i.url.endsWith("/products/orphan-orchid"))).toBe(true);
    expect(orphans.some((i) => i.url.endsWith("/products/rose-bouquet"))).toBe(false);
  });

  it("flags noindex-in-sitemap, soft 404, invalid JSON-LD, price mismatch, missing alt, hreflang return and AI bot access", async () => {
    expect((await openIssues("IDX-NOINDEX-CONFLICT")).some((i) => i.url.endsWith("/pages/hidden-in-sitemap"))).toBe(true);
    expect((await openIssues("TECH-SOFT-404")).some((i) => i.url.endsWith("/pages/gone"))).toBe(true);
    expect((await openIssues("SD-JSONLD-INVALID")).some((i) => i.url.endsWith("/blogs/news"))).toBe(true);
    expect((await openIssues("GEO-EVIDENCE-PRICE")).some((i) => i.url.endsWith("/products/price-mismatch"))).toBe(true);
    expect((await openIssues("IMG-ALT-MISSING")).some((i) => i.url.endsWith("/products/no-schema"))).toBe(true);
    expect((await openIssues("SD-PRODUCT-MISSING")).some((i) => i.url.endsWith("/products/no-schema"))).toBe(true);
    expect((await openIssues("INTL-HREFLANG-RETURN")).some((i) => i.url === `${store.origin}/`)).toBe(true);
    const bots = await openIssues("GEO-ACCESS-AI-BOTS");
    expect(bots.length).toBeGreaterThan(0);
    expect(bots[0].observed).toContain("PerplexityBot");
    expect(bots[0].observed).not.toContain("GPTBot"); // training bots are not scored
  });

  it("does not report correct pages", async () => {
    const all = await ctx.db.select().from(issues).where(and(eq(issues.shopId, shopId), eq(issues.state, "OPEN")));
    // The only finding on the clean product is the site-wide robots policy
    // that blocks PerplexityBot (a real GEO access issue, seeded on purpose).
    const rose = all.filter((i) => i.url === `${store.origin}/products/rose-bouquet`);
    expect(rose.map((i) => i.ruleId)).toEqual(["GEO-ACCESS-AI-BOTS"]);
  });

  it("scores pages and templates with denominators", async () => {
    const snaps = await ctx.db.select().from(pageSnapshots).where(eq(pageSnapshots.runId, runId));
    const rose = snaps.find((s) => s.normalizedUrl.endsWith("/products/rose-bouquet"))!;
    expect(rose.scoreTechnical).toBe(100);
    expect(rose.scoreOnPage).toBe(100);
    expect(rose.scoreGeo!).toBeLessThan(100); // PerplexityBot blocked site-wide
    expect(rose.scoreGeo!).toBeGreaterThan(90);
    const noSchema = snaps.find((s) => s.normalizedUrl.endsWith("/products/no-schema"))!;
    expect(noSchema.scoreOnPage!).toBeLessThan(90);
    const redirect = snaps.find((s) => s.normalizedUrl.endsWith("/collections/old-sale"))!;
    expect(redirect.scoreOverall).toBeNull(); // redirects are not scored as pages
    const scores = await ctx.db.select().from(scoreSnapshots).where(eq(scoreSnapshots.runId, runId));
    const store_ = scores.find((s) => s.scope === "store")!;
    expect(store_.overall).not.toBeNull();
    expect(scores.map((s) => s.scope)).toEqual(expect.arrayContaining(["template:home", "template:product", "template:collection", "template:content"]));
  });

  it("re-running does not duplicate issues", async () => {
    const before = await ctx.db.select().from(issues).where(eq(issues.shopId, shopId));
    const run2 = await newRun();
    await runCrawl(run2.id, deps());
    const after = await ctx.db.select().from(issues).where(eq(issues.shopId, shopId));
    expect(after.length).toBe(before.length);
  });

  it("cancelled run resumes without duplicate issue creation", async () => {
    const before = await ctx.db.select().from(issues).where(eq(issues.shopId, shopId));
    const run3 = await newRun({ requestsPerSecond: 3, concurrency: 1 });
    const p = runCrawl(run3.id, deps());
    // Request cancellation once a few pages are fetched.
    for (let i = 0; i < 100; i++) {
      const [r] = await ctx.db.select().from(crawlRuns).where(eq(crawlRuns.id, run3.id));
      if (r.urlsFetched >= 3) break;
      await new Promise((res) => setTimeout(res, 100));
    }
    await ctx.db.update(crawlRuns).set({ status: "CANCELLING" }).where(eq(crawlRuns.id, run3.id));
    await p;
    const [cancelled] = await ctx.db.select().from(crawlRuns).where(eq(crawlRuns.id, run3.id));
    expect(cancelled.status).toBe("CANCELLED");
    const fetchedAtCancel = cancelled.urlsFetched;
    expect(fetchedAtCancel).toBeLessThan(20);
    // Simulate a crash leftover row.
    await ctx.db.update(crawlUrls).set({ state: "FETCHING" }).where(and(eq(crawlUrls.runId, run3.id), eq(crawlUrls.state, "QUEUED")));
    await ctx.db.update(crawlRuns).set({ status: "QUEUED" }).where(eq(crawlRuns.id, run3.id));
    await runCrawl(run3.id, { ...deps() });
    const [resumed] = await ctx.db.select().from(crawlRuns).where(eq(crawlRuns.id, run3.id));
    expect(["COMPLETED", "PARTIAL"]).toContain(resumed.status);
    expect(resumed.urlsFetched).toBeGreaterThan(fetchedAtCancel);
    const after = await ctx.db.select().from(issues).where(eq(issues.shopId, shopId));
    expect(after.length).toBe(before.length);
    const edges = await ctx.db.select().from(linkEdges).where(eq(linkEdges.runId, run3.id));
    expect(new Set(edges.map((e) => `${e.sourceUrlId}|${e.targetUrl}`)).size).toBe(edges.length);
  });

  it("resolves an issue only after a re-scan verifies the fix", async () => {
    store.state.fixed = true;
    // Single-URL recheck of one page: only that URL's evaluated rules can resolve.
    const recheck = await newRun({ maxUrls: 1, maxDepth: 0, seeds: [`${store.origin}/products/lily-vase-large`] });
    await ctx.db.update(crawlRuns).set({ mode: "SINGLE_URL" }).where(eq(crawlRuns.id, recheck.id));
    await runCrawl(recheck.id, deps());
    // Duplicate-title is a site-level rule: not evaluated in single-URL mode -> still open (not checked).
    expect((await openIssues("ONP-TITLE-DUPLICATE")).length).toBe(2);
    // Full re-scan verifies the fix.
    const full = await newRun();
    await runCrawl(full.id, deps());
    expect((await openIssues("ONP-TITLE-DUPLICATE")).length).toBe(0);
    const resolved = await ctx.db.select().from(issues).where(and(eq(issues.shopId, shopId), eq(issues.ruleId, "ONP-TITLE-DUPLICATE")));
    expect(resolved.every((i) => i.state === "RESOLVED" && i.resolvedAt)).toBe(true);
    // An unrelated defect that still exists stays open.
    expect((await openIssues("TECH-REDIRECT-LOOP")).length).toBe(1);
    store.state.fixed = false;
  });
});
