/**
 * Crawl orchestrator (C01–C09, 02.01–02.05).
 *
 * Durable design: the frontier lives in PostgreSQL (crawl_url). URLs are
 * leased with FOR UPDATE SKIP LOCKED; a crashed worker's FETCHING rows are
 * re-queued on resume. Issues are upserted by fingerprint, so resuming or
 * re-running never duplicates them. Cancellation is cooperative.
 */
import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db.server";
import {
  auditLogs,
  crawlRuns,
  crawlUrls,
  issues,
  jobs,
  linkEdges,
  pageSnapshots,
  runIssues,
  scoreSnapshots,
  sites,
  type CrawlRun,
  type CrawlUrl,
  type Site,
} from "../db/schema";
import { AI_BOTS, REGISTRY_VERSION } from "./ai-bots";
import { CrawlConfigSchema, type CrawlConfig } from "./config";
import { extractHtml, robotsDirectives, type Extraction } from "./extract";
import type { Renderer } from "./renderer";
import { isAllowed, parseRobots, pathAndQueryOf, type ParsedRobots } from "./robots";
import { evaluatePage, type BotAccess, type CheckResult, type Indexability } from "./rules/page-rules";
import { ruleOf } from "./rules/registry";
import { evaluateSite, type SitePage, type TargetVerdict } from "./rules/site-rules";
import { safeFetch, type SafeFetchResult } from "./safe-fetch";
import { aggregateStore, aggregateTemplate, scorePage, SCORING_VERSION, type AggregateScore, type ScoredPage } from "./scoring";
import { parseSitemap } from "./sitemap";
import { classifyShopifyPath, isExcludedPath, normalizeUrl, originOf, priorityAdjustment, templateGroup, type PageType, type TemplateGroup } from "./url";

export interface EngineDeps {
  db: Db;
  userAgent: string;
  allowPrivateHosts: boolean;
  proxyUrl?: string; // development-only egress proxy
  renderer?: Renderer | null;
  log?: (msg: string, data?: Record<string, unknown>) => void;
}

const UA_TOKEN = "SEOGEOAuditBot";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class RateLimiter {
  private next = 0;
  private pausedUntil = 0;
  constructor(private readonly intervalMs: number) {}
  async wait() {
    const now = Date.now();
    const start = Math.max(now, this.next, this.pausedUntil);
    this.next = start + this.intervalMs;
    if (start > now) await sleep(start - now);
  }
  pause(ms: number) {
    this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
  }
}

function retryAfterMs(h: string | undefined): number | null {
  if (!h) return null;
  const n = Number(h);
  if (Number.isFinite(n)) return Math.min(n * 1000, 60_000);
  const d = Date.parse(h);
  return Number.isFinite(d) ? Math.min(Math.max(d - Date.now(), 0), 60_000) : null;
}

export function issueFingerprint(shopId: string, ruleId: string, url: string, element?: string | null) {
  return createHash("sha256").update(`${shopId}|${ruleId}|${url}|${element ?? ""}`).digest("hex");
}

interface RunCtx {
  run: CrawlRun;
  site: Site;
  config: CrawlConfig;
  origin: string;
  robots: ParsedRobots;
  limiter: RateLimiter;
  renderedTypes: Set<string>;
  deps: EngineDeps;
}

// ---------------------------------------------------------------------------
export async function runCrawl(runId: string, deps: EngineDeps): Promise<void> {
  const { db } = deps;
  const log = deps.log ?? (() => undefined);
  const [run] = await db.select().from(crawlRuns).where(eq(crawlRuns.id, runId));
  if (!run) throw new Error(`Run ${runId} not found`);
  if (["COMPLETED", "PARTIAL", "FAILED", "CANCELLED"].includes(run.status)) return;
  if (run.status === "CANCELLING") {
    await markCancelled(db, run.id);
    return;
  }
  const [site] = await db.select().from(sites).where(eq(sites.id, run.siteId));
  const config = CrawlConfigSchema.parse(run.config);
  await db.update(crawlRuns).set({ status: "RUNNING", startedAt: run.startedAt ?? new Date(), error: null }).where(eq(crawlRuns.id, run.id));
  await db.update(jobs).set({ status: "RUNNING", startedAt: new Date(), total: config.maxUrls }).where(and(eq(jobs.refId, run.id), eq(jobs.shopId, run.shopId)));
  // Crash recovery: anything left FETCHING was never completed.
  await db.update(crawlUrls).set({ state: "QUEUED" }).where(and(eq(crawlUrls.runId, run.id), eq(crawlUrls.state, "FETCHING")));

  try {
    const ctx: RunCtx = {
      run,
      site,
      config,
      origin: site.origin,
      robots: parseRobots(""),
      limiter: new RateLimiter(1000 / config.requestsPerSecond),
      renderedTypes: new Set(),
      deps,
    };
    if (!run.preflightDone) {
      await setPhase(db, run.id, "preflight");
      await preflight(ctx);
    } else {
      const robotsText = (run.robotsTxt as { body?: string } | null)?.body ?? "";
      ctx.robots = parseRobots(robotsText);
    }
    await setPhase(db, run.id, "crawling");
    const cancelled = await crawlLoop(ctx);
    if (cancelled) {
      await markCancelled(db, run.id);
      log("crawl cancelled", { runId });
      return;
    }
    await setPhase(db, run.id, "verifying_links");
    const targets = await verifyLinks(ctx);
    if (await isCancelRequested(db, run.id)) {
      await markCancelled(db, run.id);
      return;
    }
    await setPhase(db, run.id, "finalizing");
    await finalize(ctx, targets);
    log("crawl finished", { runId });
  } catch (err) {
    const message = (err as Error).message?.slice(0, 1000) ?? String(err);
    await db.update(crawlRuns).set({ status: "FAILED", error: message, finishedAt: new Date() }).where(eq(crawlRuns.id, run.id));
    await db.update(jobs).set({ status: "FAILED", error: message, finishedAt: new Date() }).where(and(eq(jobs.refId, run.id), eq(jobs.shopId, run.shopId)));
    throw err;
  }
}

async function setPhase(db: Db, runId: string, phase: string) {
  await db.update(crawlRuns).set({ phase }).where(eq(crawlRuns.id, runId));
}

async function isCancelRequested(db: Db, runId: string) {
  const [r] = await db.select({ status: crawlRuns.status }).from(crawlRuns).where(eq(crawlRuns.id, runId));
  return r?.status === "CANCELLING" || r?.status === "CANCELLED";
}

async function markCancelled(db: Db, runId: string) {
  const [r] = await db.update(crawlRuns).set({ status: "CANCELLED", finishedAt: new Date(), phase: null }).where(eq(crawlRuns.id, runId)).returning();
  if (r) await db.update(jobs).set({ status: "CANCELLED", finishedAt: new Date() }).where(and(eq(jobs.refId, runId), eq(jobs.shopId, r.shopId)));
}

// ---------------------------------------------------------------------------
// Pre-flight: robots.txt, AI discovery files, sitemaps, seeds
// ---------------------------------------------------------------------------
async function fetchText(ctx: RunCtx, url: string, maxBytes = 5 * 1024 * 1024): Promise<SafeFetchResult> {
  await ctx.limiter.wait();
  return safeFetch(url, {
    userAgent: ctx.deps.userAgent,
    allowPrivateHosts: ctx.deps.allowPrivateHosts, proxyUrl: ctx.deps.proxyUrl,
    maxBytes,
    timeoutMs: 20_000,
    accept: "text/plain,application/xml,text/xml,text/markdown,*/*;q=0.5",
  });
}

async function preflight(ctx: RunCtx) {
  const { db } = ctx.deps;
  const { run, origin, config } = ctx;

  // robots.txt
  const rob = await fetchText(ctx, `${origin}/robots.txt`, 512 * 1024);
  const robotsBody = rob.status && rob.status < 300 && rob.body ? rob.body : "";
  ctx.robots = parseRobots(robotsBody);
  const robotsTxt = {
    url: `${origin}/robots.txt`,
    status: rob.status,
    error: rob.error ?? null,
    body: robotsBody.slice(0, 64 * 1024),
    sitemaps: ctx.robots.sitemaps,
    groups: ctx.robots.groups.map((g) => ({ agents: g.agents, rules: g.rules.length, crawlDelay: g.crawlDelay ?? null })),
    invalidLines: ctx.robots.invalidLines.slice(0, 20),
    fetchedAt: new Date().toISOString(),
  };

  // AI crawler access at representative paths (G02/G03)
  const samplePaths = ["/", "/products/sample", "/collections/sample", "/blogs/news/sample", "/pages/sample"];
  const aiCrawlerAccess = {
    registryVersion: REGISTRY_VERSION,
    bots: AI_BOTS.map((b) => {
      const verdicts = samplePaths.map((p) => {
        const v = isAllowed(ctx.robots, b.token, p);
        return { path: p, allowed: v.allowed, matchedAgent: v.matchedAgent, rule: v.rule ? `${v.rule.allow ? "Allow" : "Disallow"}: ${v.rule.pattern} (line ${v.rule.line})` : null };
      });
      return { ...b, verdicts, allowedAll: verdicts.every((v) => v.allowed), blockedPaths: verdicts.filter((v) => !v.allowed).map((v) => v.path) };
    }),
  };

  // AI discovery files (G01) — inspected, never modified.
  const discoveryFiles = [];
  if (run.mode === "FULL") {
    for (const path of ["/llms.txt", "/llms-full.txt", "/agents.md"]) {
      const r = await fetchText(ctx, `${origin}${path}`, 2 * 1024 * 1024);
      const body = r.body ?? "";
      const looksHtml = /<html[\s>]/i.test(body.slice(0, 2000));
      const present = !!r.status && r.status >= 200 && r.status < 300 && r.chain.length === 0 && !looksHtml && body.trim().length > 0;
      discoveryFiles.push({
        path,
        url: `${origin}${path}`,
        status: r.status,
        finalUrl: r.finalUrl,
        redirected: r.chain.length > 0,
        contentType: r.contentType,
        bytes: r.bytes,
        present,
        servedHtml: looksHtml,
        lines: present ? body.split("\n").length : 0,
        markdownLinks: present ? (body.match(/\]\((https?:\/\/[^)\s]+)\)/g) ?? []).length : 0,
        hasH1: present ? /^#\s+\S/m.test(body) : false,
        excerpt: present ? body.slice(0, 800) : null,
        error: r.error ?? null,
      });
    }
  }

  // Sitemaps (I06, 04.04)
  const sitemapUrls = new Map<string, { lastmod?: string }>();
  const sitemapSummary: { sitemaps: { url: string; status: number | null; kind: string; urlCount: number; error?: string }[]; urlCount: number; truncated: boolean; outOfScope: number } = { sitemaps: [], urlCount: 0, truncated: false, outOfScope: 0 };
  if (run.mode === "FULL") {
    const queue = [...new Set([...ctx.robots.sitemaps, `${origin}/sitemap.xml`].map((u) => normalizeUrl(u)).filter((u): u is string => !!u))];
    const seen = new Set<string>();
    while (queue.length && seen.size < 60) {
      const smUrl = queue.shift()!;
      if (seen.has(smUrl)) continue;
      seen.add(smUrl);
      if (originOf(smUrl) !== origin) {
        sitemapSummary.sitemaps.push({ url: smUrl, status: null, kind: "skipped", urlCount: 0, error: "Different origin" });
        continue;
      }
      const r = await fetchText(ctx, smUrl, 20 * 1024 * 1024);
      if (!r.status || r.status >= 300 || !r.body) {
        sitemapSummary.sitemaps.push({ url: smUrl, status: r.status, kind: "error", urlCount: 0, error: r.error?.message ?? `HTTP ${r.status}` });
        continue;
      }
      const parsed = parseSitemap(r.body);
      sitemapSummary.sitemaps.push({ url: smUrl, status: r.status, kind: parsed.kind, urlCount: parsed.kind === "index" ? parsed.sitemaps.length : parsed.urls.length, ...(parsed.error ? { error: parsed.error } : {}) });
      for (const child of parsed.sitemaps) {
        const n = normalizeUrl(child);
        if (n && !seen.has(n)) queue.push(n);
      }
      for (const u of parsed.urls) {
        if (sitemapUrls.size >= config.maxSitemapUrls) {
          sitemapSummary.truncated = true;
          break;
        }
        const n = normalizeUrl(u.loc);
        if (!n) continue;
        if (originOf(n) !== origin) {
          sitemapSummary.outOfScope++;
          continue;
        }
        sitemapUrls.set(n, { lastmod: u.lastmod });
      }
    }
    sitemapSummary.urlCount = sitemapUrls.size;
  }

  // Seeds: homepage + sitemap URLs (prioritized round-robin across templates
  // so a limited crawl still covers every template) or explicit seeds.
  type Row = typeof crawlUrls.$inferInsert;
  const rows: Row[] = [];
  const add = (url: string, depth: number, priority: number, source: string, inSitemap: boolean) => {
    const u = new URL(url);
    const { pageType, locale } = classifyShopifyPath(u.pathname);
    const excluded = isExcludedPath(u.pathname, u.search) ?? matchesExclude(url, config.excludePatterns);
    rows.push({
      shopId: run.shopId, runId: run.id, url, normalizedUrl: url, pageType, locale, depth, priority, source, inSitemap,
      state: excluded ? "SKIPPED" : "QUEUED", skipReason: excluded,
    });
  };
  if (run.mode === "SINGLE_URL") {
    for (const s of config.seeds) {
      const n = normalizeUrl(s);
      if (n && originOf(n) === origin) add(n, 0, 100, "seed", false);
    }
  } else {
    const home = `${origin}/`;
    add(home, 0, 100, "seed", sitemapUrls.has(home));
    const rankByType = new Map<string, number>();
    for (const url of sitemapUrls.keys()) {
      if (url === home) continue;
      const { pageType } = classifyShopifyPath(new URL(url).pathname);
      const rank = rankByType.get(pageType) ?? 0;
      rankByType.set(pageType, rank + 1);
      add(url, 1, Math.max(1, 60 - rank), "sitemap", true);
    }
    for (const s of config.seeds) {
      const n = normalizeUrl(s);
      if (n && originOf(n) === origin && !sitemapUrls.has(n) && n !== home) add(n, 0, 90, "seed", false);
    }
  }
  for (let i = 0; i < rows.length; i += 1000) {
    await db.insert(crawlUrls).values(rows.slice(i, i + 1000)).onConflictDoNothing();
  }
  const skipped = rows.filter((r) => r.state === "SKIPPED").length;
  await db.update(crawlRuns).set({
    preflightDone: true,
    robotsTxt,
    aiCrawlerAccess,
    discoveryFiles,
    sitemapSummary,
    urlsDiscovered: rows.length,
    urlsSkipped: skipped,
  }).where(eq(crawlRuns.id, run.id));
}

function matchesExclude(url: string, patterns: string[]): string | null {
  for (const p of patterns) {
    if (!p) continue;
    const re = new RegExp("^" + p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*"));
    if (re.test(new URL(url).pathname)) return `excluded_by_pattern:${p}`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Crawl loop
// ---------------------------------------------------------------------------
async function leaseBatch(db: Db, runId: string, n: number): Promise<CrawlUrl[]> {
  const res = await db.execute(sql`
    UPDATE crawl_url SET state = 'FETCHING', attempts = attempts + 1, updated_at = now()
    WHERE id IN (
      SELECT id FROM crawl_url
      WHERE run_id = ${runId} AND state = 'QUEUED'
      ORDER BY priority DESC, depth ASC, created_at ASC
      LIMIT ${n}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, url, normalized_url, page_type, locale, depth, priority, source, in_sitemap, attempts`);
  return (res.rows as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    url: r.url as string,
    normalizedUrl: r.normalized_url as string,
    pageType: r.page_type as string,
    locale: (r.locale as string) ?? null,
    depth: r.depth as number,
    priority: r.priority as number,
    source: r.source as string,
    inSitemap: r.in_sitemap as boolean,
    attempts: r.attempts as number,
  })) as unknown as CrawlUrl[];
}

async function crawlLoop(ctx: RunCtx): Promise<boolean> {
  const { db } = ctx.deps;
  const { run, config } = ctx;
  for (;;) {
    if (await isCancelRequested(db, run.id)) return true;
    const [counts] = await db.select({ fetched: crawlRuns.urlsFetched, failed: crawlRuns.urlsFailed }).from(crawlRuns).where(eq(crawlRuns.id, run.id));
    const processed = (counts?.fetched ?? 0) + (counts?.failed ?? 0);
    if (processed >= config.maxUrls) break;
    const batch = await leaseBatch(db, run.id, Math.min(config.concurrency, config.maxUrls - processed));
    if (!batch.length) break;
    await Promise.all(batch.map((u) => processUrl(ctx, u)));
  }
  // URLs left in the queue were not crawled because of the URL limit.
  const left = await db.update(crawlUrls).set({ state: "SKIPPED", skipReason: "crawl_limit" }).where(and(eq(crawlUrls.runId, run.id), eq(crawlUrls.state, "QUEUED"))).returning({ id: crawlUrls.id });
  if (left.length) await db.update(crawlRuns).set({ urlsSkipped: sql`${crawlRuns.urlsSkipped} + ${left.length}` }).where(eq(crawlRuns.id, run.id));
  return false;
}

async function bump(db: Db, runId: string, field: "urlsFetched" | "urlsFailed" | "urlsSkipped" | "pagesRendered" | "urlsDiscovered", by = 1) {
  const col = crawlRuns[field];
  await db.update(crawlRuns).set({ [field]: sql`${col} + ${by}` }).where(eq(crawlRuns.id, runId));
}

function botAccessFor(robots: ParsedRobots, path: string): BotAccess[] {
  return AI_BOTS.map((b) => ({ token: b.token, allowed: isAllowed(robots, b.token, path).allowed, scored: b.scored, purpose: b.purpose }));
}

function boundedExtraction(x: Extraction) {
  const { links, images, ...rest } = x;
  return {
    ...rest,
    images: images.slice(0, 60),
    linkSummary: {
      unique: links.length,
      total: x.linkCount,
      internalContextual: links.filter((l) => !l.navigational).length,
    },
  };
}

async function processUrl(ctx: RunCtx, u: CrawlUrl): Promise<void> {
  const { db } = ctx.deps;
  const { run, config, origin } = ctx;
  const path = pathAndQueryOf(u.url);
  const pageType = u.pageType as PageType;
  const ourVerdict = isAllowed(ctx.robots, UA_TOKEN, path);
  const searchAllowed = isAllowed(ctx.robots, "Googlebot", path).allowed;
  const botAccess = botAccessFor(ctx.robots, path);

  if (!ourVerdict.allowed) {
    // Respect robots (C09). Record evidence without fetching.
    const evidence = {
      url: u.normalizedUrl, pageType, status: null, finalUrl: u.url, chain: [], timingMs: 0, contentType: null, isHtml: false,
      directives: new Set<string>(), inSitemap: u.inSitemap, robotsAllowed: false, botAccess,
    };
    const checks: CheckResult[] = u.inSitemap
      ? [{ ruleId: "IDX-ROBOTS-BLOCKED-SITEMAP", status: "fail", observed: `Disallowed by "${ourVerdict.rule?.pattern}" (robots.txt line ${ourVerdict.rule?.line})`, expected: "Sitemap URLs are crawlable", evidence: { rule: ourVerdict.rule } }]
      : [];
    await db.insert(pageSnapshots).values({
      shopId: run.shopId, runId: run.id, urlId: u.id, normalizedUrl: u.normalizedUrl, pageType, indexability: "robots_blocked",
      checks, finalUrl: evidence.finalUrl,
    }).onConflictDoNothing();
    await db.update(crawlUrls).set({ state: "SKIPPED", skipReason: "robots_disallowed" }).where(eq(crawlUrls.id, u.id));
    await bump(db, run.id, "urlsSkipped");
    return;
  }

  await ctx.limiter.wait();
  const res = await safeFetch(u.url, { userAgent: ctx.deps.userAgent, allowPrivateHosts: ctx.deps.allowPrivateHosts, proxyUrl: ctx.deps.proxyUrl, maxBytes: 5 * 1024 * 1024, timeoutMs: 20_000 });
  // Politeness: honor 429/503 Retry-After once per URL attempt.
  if ((res.status === 429 || res.status === 503) && (u.attempts ?? 1) < 3) {
    const wait = retryAfterMs(res.headers["retry-after"]) ?? 5_000 * (u.attempts ?? 1);
    ctx.limiter.pause(wait);
    await db.update(crawlUrls).set({ state: "QUEUED", lastError: `HTTP ${res.status}, retrying after ${wait}ms` }).where(eq(crawlUrls.id, u.id));
    return;
  }

  // Follow redirect destination as its own URL (in scope only).
  if (res.chain.length > 0 && !res.error) {
    const final = normalizeUrl(res.finalUrl);
    if (final && originOf(final) === origin) await enqueue(ctx, [{ url: final, depth: u.depth, source: "redirect" }]);
  }

  const isHtml = /text\/html|application\/xhtml/i.test(res.contentType ?? "");
  const ok = res.status !== null && res.status >= 200 && res.status < 300 && res.chain.length === 0;
  const extraction = ok && isHtml && res.body ? extractHtml(res.body, res.finalUrl) : undefined;
  const directives = robotsDirectives(extraction?.metaRobots ?? [], res.headers["x-robots-tag"]);

  let rendered: { wordCount: number; title: string | null; h1Count: number } | null = null;
  const renderer = ctx.deps.renderer;
  // Render sample: the first page of each template, plus any page whose raw
  // main area has scripts but very little text (likely client-side rendered).
  const likelyJsDependent = !!extraction && extraction.wordCount < 25 && extraction.mainScriptCount > 0;
  const wantsRender = extraction && (likelyJsDependent || !ctx.renderedTypes.has(pageType));
  if (renderer && extraction && wantsRender && config.renderBudget > 0) {
    const [r] = await db.select({ n: crawlRuns.pagesRendered }).from(crawlRuns).where(eq(crawlRuns.id, run.id));
    if ((r?.n ?? 0) < config.renderBudget) {
      ctx.renderedTypes.add(pageType);
      try {
        rendered = await renderer.render(res.finalUrl);
        await bump(db, run.id, "pagesRendered");
      } catch (err) {
        ctx.deps.log?.("render failed", { url: u.url, err: (err as Error).message });
      }
    }
  }

  const { checks, indexability } = evaluatePage({
    url: u.normalizedUrl,
    pageType,
    status: res.status,
    finalUrl: res.finalUrl,
    chain: res.chain,
    fetchError: res.error,
    timingMs: res.timingMs,
    contentType: res.contentType,
    isHtml,
    extraction,
    directives,
    xRobotsTag: res.headers["x-robots-tag"],
    inSitemap: u.inSitemap,
    robotsAllowed: searchAllowed,
    botAccess,
    rendered,
  });

  await db.insert(pageSnapshots).values({
    shopId: run.shopId,
    runId: run.id,
    urlId: u.id,
    normalizedUrl: u.normalizedUrl,
    pageType,
    statusCode: res.status,
    finalUrl: res.finalUrl,
    redirectChain: res.chain,
    contentType: res.contentType,
    bytes: res.bytes,
    timingMs: res.timingMs,
    headers: res.headers,
    indexability,
    title: extraction?.titles[0] ?? null,
    metaDescription: extraction?.metaDescriptions.find(Boolean) ?? null,
    canonical: extraction?.canonicals[0] ?? null,
    h1: extraction?.h1s[0] ?? null,
    wordCount: extraction?.wordCount ?? null,
    contentHash: extraction?.contentHash ?? null,
    extraction: extraction ? boundedExtraction(extraction) : null,
    rendered: rendered ?? null,
    checks,
  }).onConflictDoNothing();

  if (extraction) {
    const links = extraction.links;
    const edgeRows = links.map((l) => ({
      shopId: run.shopId,
      runId: run.id,
      sourceUrlId: u.id,
      targetUrl: l.href,
      internal: originOf(l.href) === origin,
      anchor: l.anchor || null,
      rel: l.rel,
      navigational: l.navigational,
    }));
    for (let i = 0; i < edgeRows.length; i += 500) {
      await db.insert(linkEdges).values(edgeRows.slice(i, i + 500)).onConflictDoNothing();
    }
    if (run.mode === "FULL" && u.depth < config.maxDepth) {
      const nofollow = directives.has("nofollow");
      if (!nofollow) {
        await enqueue(
          ctx,
          links.filter((l) => originOf(l.href) === origin && !/\bnofollow\b/i.test(l.rel ?? "")).map((l) => ({ url: l.href, depth: u.depth + 1, source: "link" })),
        );
      }
    }
  }

  const failed = res.status === null;
  await db.update(crawlUrls).set({ state: failed ? "FAILED" : "PARSED", lastError: res.error ? `${res.error.code}: ${res.error.message}` : null }).where(eq(crawlUrls.id, u.id));
  await bump(db, run.id, failed ? "urlsFailed" : "urlsFetched");
  await db.update(jobs).set({ processed: sql`${jobs.processed} + 1`, ...(failed ? { failed: sql`${jobs.failed} + 1` } : {}) }).where(and(eq(jobs.refId, run.id), eq(jobs.shopId, run.shopId)));
}

async function enqueue(ctx: RunCtx, items: { url: string; depth: number; source: string }[]) {
  if (!items.length) return;
  const { db } = ctx.deps;
  const { run, config } = ctx;
  const rows = items.map((it) => {
    const u = new URL(it.url);
    const { pageType, locale } = classifyShopifyPath(u.pathname);
    const excluded = isExcludedPath(u.pathname, u.search) ?? matchesExclude(it.url, config.excludePatterns);
    return {
      shopId: run.shopId, runId: run.id, url: it.url, normalizedUrl: it.url, pageType, locale, depth: it.depth,
      priority: Math.max(0, 45 - it.depth * 10 + priorityAdjustment(u.pathname, pageType)), source: it.source, inSitemap: false,
      state: (excluded ? "SKIPPED" : "QUEUED") as "SKIPPED" | "QUEUED", skipReason: excluded,
    };
  });
  const inserted = await db.insert(crawlUrls).values(rows).onConflictDoNothing().returning({ state: crawlUrls.state });
  if (inserted.length) {
    await bump(db, run.id, "urlsDiscovered", inserted.length);
    const sk = inserted.filter((r) => r.state === "SKIPPED").length;
    if (sk) await bump(db, run.id, "urlsSkipped", sk);
  }
}

// ---------------------------------------------------------------------------
// Link verification (L01, 08.05)
// ---------------------------------------------------------------------------
function outcomeOf(r: SafeFetchResult): TargetVerdict {
  if (r.error?.code === "timeout") return { status: null, outcome: "timeout" };
  if (r.error && r.error.code.startsWith("blocked")) return { status: null, outcome: "blocked" };
  if (r.error?.code === "redirect_loop") return { status: null, outcome: "broken" };
  if (r.status === null) return { status: null, outcome: "timeout" };
  if (r.status >= 400) return { status: r.status, outcome: "broken" };
  if (r.chain.length > 0) return { status: r.chain[0].status, outcome: "redirect" };
  return { status: r.status, outcome: "ok" };
}

async function verifyLinks(ctx: RunCtx): Promise<Map<string, TargetVerdict>> {
  const { db } = ctx.deps;
  const { run, config, origin } = ctx;
  const verdicts = new Map<string, TargetVerdict>();

  // 1. Targets that were crawled: derive outcome from their snapshot.
  const crawled = await db
    .select({ url: crawlUrls.normalizedUrl, state: crawlUrls.state, skip: crawlUrls.skipReason, status: pageSnapshots.statusCode, chain: pageSnapshots.redirectChain, idx: pageSnapshots.indexability })
    .from(crawlUrls)
    .leftJoin(pageSnapshots, eq(pageSnapshots.urlId, crawlUrls.id))
    .where(eq(crawlUrls.runId, run.id));
  const crawledMap = new Map(crawled.map((c) => [c.url, c]));
  for (const c of crawled) {
    if (c.state === "PARSED") {
      const chain = (c.chain as unknown[] | null) ?? [];
      verdicts.set(c.url, {
        status: c.status,
        outcome: c.status !== null && c.status >= 400 ? "broken" : chain.length ? "redirect" : "ok",
        noindex: c.idx === "noindex",
      });
    } else if (c.state === "FAILED") verdicts.set(c.url, { status: null, outcome: "timeout" });
    else if (c.skip === "robots_disallowed") verdicts.set(c.url, { status: null, outcome: "blocked" });
  }

  // 2. Internal + canonical targets not crawled (limit, depth or exclusions).
  const edgeTargets = await db
    .selectDistinct({ url: linkEdges.targetUrl, internal: linkEdges.internal })
    .from(linkEdges)
    .where(eq(linkEdges.runId, run.id));
  const canonicalTargets = await db
    .selectDistinct({ url: pageSnapshots.canonical })
    .from(pageSnapshots)
    .where(and(eq(pageSnapshots.runId, run.id), sql`${pageSnapshots.canonical} IS NOT NULL`));
  const internalToCheck = [
    ...new Set([
      ...edgeTargets.filter((t) => t.internal).map((t) => t.url),
      ...canonicalTargets.map((c) => c.url!).filter((u) => originOf(u) === origin),
    ]),
  ].filter((u) => !verdicts.has(u) && !(crawledMap.get(u)?.skip ?? "").startsWith("private"));
  const externalToCheck = config.checkExternalLinks ? edgeTargets.filter((t) => !t.internal).map((t) => t.url) : [];

  const check = async (url: string, internal: boolean) => {
    if (await isCancelRequested(db, run.id)) return;
    if (internal) {
      const p = pathAndQueryOf(url);
      if (!isAllowed(ctx.robots, UA_TOKEN, p).allowed) {
        verdicts.set(url, { status: null, outcome: "blocked" });
        return;
      }
      const ex = isExcludedPath(new URL(url).pathname, new URL(url).search);
      if (ex) {
        verdicts.set(url, { status: null, outcome: "unchecked" });
        return;
      }
    }
    await ctx.limiter.wait();
    let r = await safeFetch(url, { userAgent: ctx.deps.userAgent, allowPrivateHosts: ctx.deps.allowPrivateHosts, proxyUrl: ctx.deps.proxyUrl, method: "HEAD", timeoutMs: internal ? 15_000 : 8_000, maxRedirects: 5 });
    if (r.status === 405 || r.status === 501 || (r.status === 403 && !internal)) {
      r = await safeFetch(url, { userAgent: ctx.deps.userAgent, allowPrivateHosts: ctx.deps.allowPrivateHosts, proxyUrl: ctx.deps.proxyUrl, method: "GET", maxBytes: 64 * 1024, timeoutMs: internal ? 15_000 : 8_000 });
    }
    verdicts.set(url, outcomeOf(r));
  };
  const runPool = async (urls: string[], internal: boolean) => {
    let i = 0;
    const workers = Array.from({ length: Math.min(config.concurrency, urls.length) }, async () => {
      while (i < urls.length) {
        const url = urls[i++];
        await check(url, internal);
      }
    });
    await Promise.all(workers);
  };
  await runPool(internalToCheck.slice(0, config.maxInternalChecks), true);
  await runPool(externalToCheck.slice(0, config.maxExternalChecks), false);

  // 3. Persist outcomes on edges.
  const entries = [...verdicts.entries()];
  for (let i = 0; i < entries.length; i += 500) {
    const chunk = entries.slice(i, i + 500);
    const urls = chunk.map(([u]) => u);
    const statuses = chunk.map(([, v]) => v.status);
    const outcomes = chunk.map(([, v]) => v.outcome);
    await db.execute(sql`
      UPDATE link_edge e SET target_status = v.status, target_outcome = v.outcome
      FROM (SELECT unnest(${sql.param(urls)}::text[]) AS url, unnest(${sql.param(statuses)}::int[]) AS status, unnest(${sql.param(outcomes)}::text[]) AS outcome) v
      WHERE e.run_id = ${run.id} AND e.target_url = v.url`);
  }
  await db.execute(sql`UPDATE link_edge SET target_outcome = 'unchecked' WHERE run_id = ${run.id} AND target_outcome IS NULL`);
  return verdicts;
}

// ---------------------------------------------------------------------------
// Finalize: site rules, scores, issue lifecycle (02.04)
// ---------------------------------------------------------------------------
async function finalize(ctx: RunCtx, targets: Map<string, TargetVerdict>) {
  const { db } = ctx.deps;
  const { run, site } = ctx;
  const snaps = await db
    .select({
      id: pageSnapshots.id, urlId: pageSnapshots.urlId, url: pageSnapshots.normalizedUrl, pageType: pageSnapshots.pageType,
      status: pageSnapshots.statusCode, chain: pageSnapshots.redirectChain, indexability: pageSnapshots.indexability,
      title: pageSnapshots.title, description: pageSnapshots.metaDescription, canonical: pageSnapshots.canonical,
      contentHash: pageSnapshots.contentHash, wordCount: pageSnapshots.wordCount, extraction: pageSnapshots.extraction,
      checks: pageSnapshots.checks, contentType: pageSnapshots.contentType, inSitemap: crawlUrls.inSitemap,
    })
    .from(pageSnapshots)
    .innerJoin(crawlUrls, eq(crawlUrls.id, pageSnapshots.urlId))
    .where(eq(pageSnapshots.runId, run.id));

  const htmlOk = (s: (typeof snaps)[number]) =>
    s.status !== null && s.status >= 200 && s.status < 300 && ((s.chain as unknown[] | null)?.length ?? 0) === 0 && /html/i.test(s.contentType ?? "") && !!s.extraction;
  // Canonicalized duplicates are represented by their canonical page and not scored separately.
  const scorable = (s: (typeof snaps)[number]) => htmlOk(s) && s.indexability !== "alternate_canonical";

  const pages: SitePage[] = snaps.map((s) => ({
    urlId: s.urlId,
    url: s.url,
    pageType: s.pageType as PageType,
    inSitemap: s.inSitemap,
    status: s.status,
    chainLength: (s.chain as unknown[] | null)?.length ?? 0,
    indexability: s.indexability as Indexability,
    htmlOk: htmlOk(s),
    scorable: scorable(s),
    title: s.title,
    description: s.description,
    canonical: s.canonical,
    contentHash: s.contentHash,
    wordCount: s.wordCount,
    hreflang: ((s.extraction as { hreflang?: { hreflang: string; href: string }[] } | null)?.hreflang) ?? [],
  }));
  const edges = await db
    .select({ sourceUrlId: linkEdges.sourceUrlId, targetUrl: linkEdges.targetUrl, internal: linkEdges.internal, anchor: linkEdges.anchor, navigational: linkEdges.navigational, targetStatus: linkEdges.targetStatus, targetOutcome: linkEdges.targetOutcome })
    .from(linkEdges)
    .where(eq(linkEdges.runId, run.id));
  const [skippedLimit] = await db.select({ n: sql<number>`count(*)::int` }).from(crawlUrls).where(and(eq(crawlUrls.runId, run.id), eq(crawlUrls.skipReason, "crawl_limit")));
  const siteChecks = run.mode === "FULL"
    ? evaluateSite({ pages, edges, targets, crawlComplete: (skippedLimit?.n ?? 0) === 0 })
    : new Map<string, CheckResult[]>();

  // Scores per page
  const scored: (ScoredPage & { pageType: string })[] = [];
  const now = new Date();
  for (const s of snaps) {
    const checks = [...((s.checks as CheckResult[] | null) ?? []), ...(siteChecks.get(s.urlId) ?? [])];
    const isScorable = scorable(s);
    const ps = isScorable ? scorePage(checks) : null;
    await db.update(pageSnapshots).set({
      checks,
      scoreOverall: ps?.overall ?? null,
      scoreTechnical: ps?.technical.score ?? null,
      scoreOnPage: ps?.onpage.score ?? null,
      scoreGeo: ps?.geo.score ?? null,
      scoreDetail: ps ? { technical: ps.technical, onpage: ps.onpage, geo: ps.geo, counts: ps.counts, version: SCORING_VERSION } : null,
    }).where(eq(pageSnapshots.id, s.id));
    if (ps) scored.push({ pageType: s.pageType, group: templateGroup(s.pageType as PageType), overall: ps.overall, technical: ps.technical.score, onpage: ps.onpage.score, geo: ps.geo.score });
    s.checks = checks;
  }

  // Template + store aggregates (full crawls only; single-URL rechecks don't redefine store health)
  if (run.mode === "FULL") {
    const byGroup: Partial<Record<TemplateGroup, AggregateScore>> = {};
    const groups = new Set(scored.map((p) => p.group));
    for (const g of groups) byGroup[g] = aggregateTemplate(scored.filter((p) => p.group === g));
    const store = aggregateStore(byGroup);
    const rows = [
      { scope: "store", agg: store },
      ...Object.entries(byGroup).map(([g, agg]) => ({ scope: `template:${g}`, agg: agg! })),
    ];
    for (const r of rows) {
      await db.insert(scoreSnapshots).values({
        shopId: run.shopId, runId: run.id, scope: r.scope, pagesScored: r.agg.pagesScored,
        overall: r.agg.overall, technical: r.agg.technical, onPage: r.agg.onpage, geo: r.agg.geo, scoringVersion: SCORING_VERSION,
      }).onConflictDoUpdate({
        target: [scoreSnapshots.runId, scoreSnapshots.scope],
        set: { pagesScored: r.agg.pagesScored, overall: r.agg.overall, technical: r.agg.technical, onPage: r.agg.onpage, geo: r.agg.geo },
      });
    }
  }

  // Issue lifecycle
  const passPairs: { rule: string; url: string }[] = [];
  for (const s of snaps) {
    for (const c of (s.checks as CheckResult[]) ?? []) {
      if (c.status === "na") continue;
      if (c.status === "pass") {
        passPairs.push({ rule: c.ruleId, url: s.url });
        continue;
      }
      const def = ruleOf(c.ruleId);
      const fp = issueFingerprint(run.shopId, c.ruleId, s.url, c.element);
      const [row] = await db.insert(issues).values({
        shopId: run.shopId, siteId: site.id, fingerprint: fp, ruleId: c.ruleId, ruleVersion: def.version, category: def.category,
        severity: def.severity, url: s.url, pageType: s.pageType, element: c.element ?? null,
        observed: c.observed?.slice(0, 2000) ?? null, expected: c.expected?.slice(0, 500) ?? null,
        evidence: { ...(c.evidence ?? {}), ...(c.status === "partial" ? { partialScore: c.score } : {}) },
        confidence: c.confidence ?? "high", state: "OPEN", firstRunId: run.id, lastRunId: run.id,
        firstSeenAt: now, lastSeenAt: now, lastCheckedAt: now,
      }).onConflictDoUpdate({
        target: [issues.shopId, issues.fingerprint],
        set: {
          ruleVersion: def.version, severity: def.severity, observed: c.observed?.slice(0, 2000) ?? null, expected: c.expected?.slice(0, 500) ?? null,
          evidence: { ...(c.evidence ?? {}), ...(c.status === "partial" ? { partialScore: c.score } : {}) },
          confidence: c.confidence ?? "high", lastRunId: run.id, lastSeenAt: now, lastCheckedAt: now,
          state: sql`CASE WHEN ${issues.state} = 'IGNORED' THEN 'IGNORED'::issue_state ELSE 'OPEN'::issue_state END`,
          resolvedAt: sql`CASE WHEN ${issues.state} = 'IGNORED' THEN ${issues.resolvedAt} ELSE NULL END`,
        },
      }).returning({ id: issues.id });
      await db.insert(runIssues).values({ runId: run.id, issueId: row.id }).onConflictDoNothing();
    }
  }
  // Open -> resolved only when this run re-evaluated the same rule on the same URL and it passed.
  for (let i = 0; i < passPairs.length; i += 2000) {
    const chunk = passPairs.slice(i, i + 2000);
    await db.execute(sql`
      UPDATE issue SET state = 'RESOLVED', resolved_at = now(), last_checked_at = now(), last_run_id = ${run.id}
      FROM (SELECT unnest(${sql.param(chunk.map((p) => p.rule))}::text[]) AS rule_id, unnest(${sql.param(chunk.map((p) => p.url))}::text[]) AS url) v
      WHERE issue.shop_id = ${run.shopId} AND issue.site_id = ${site.id} AND issue.state = 'OPEN'
        AND issue.rule_id = v.rule_id AND issue.url = v.url`);
  }

  // Site facts (theme detection etc.)
  const home = snaps.find((s) => s.pageType === "home" && s.extraction);
  const hx = home?.extraction as { shopify?: { detected: boolean; theme: Record<string, unknown> | null }; passwordPage?: boolean; policyLinks?: string[] } | undefined;
  const siteFacts = {
    shopifyDetected: hx?.shopify?.detected ?? null,
    theme: hx?.shopify?.theme ?? null,
    passwordProtected: hx?.passwordPage ?? null,
    policyLinksOnHome: hx?.policyLinks ?? [],
  };
  if (hx?.shopify?.theme) {
    const t = hx.shopify.theme;
    await db.update(sites).set({ themeName: String(t.schema_name ?? t.name ?? "Unknown theme"), themeInfo: t }).where(eq(sites.id, site.id));
  }

  const [counts] = await db.select({ failed: crawlRuns.urlsFailed }).from(crawlRuns).where(eq(crawlRuns.id, run.id));
  const status = (counts?.failed ?? 0) > 0 ? "PARTIAL" : "COMPLETED";
  await db.update(crawlRuns).set({ status, siteFacts, finishedAt: new Date(), phase: null }).where(eq(crawlRuns.id, run.id));
  await db.update(jobs).set({ status, finishedAt: new Date() }).where(and(eq(jobs.refId, run.id), eq(jobs.shopId, run.shopId)));
  await db.insert(auditLogs).values({ shopId: run.shopId, actor: "worker", action: "crawl.finished", target: run.id, details: { status, mode: run.mode, origin: site.origin } });
}

/** Utility for tests/ops: issues currently open for a site. */
export async function openIssueCount(db: Db, shopId: string, siteId: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(issues).where(and(eq(issues.shopId, shopId), eq(issues.siteId, siteId), inArray(issues.state, ["OPEN"])));
  return r?.n ?? 0;
}
