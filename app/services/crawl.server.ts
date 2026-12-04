/**
 * Crawl commands (B05): start, cancel, resume, single-URL recheck.
 * All commands are tenant-scoped and idempotent; they create asynchronous jobs.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db.server";
import { auditLogs, crawlRuns, jobs, sites, type Site } from "../db/schema";
import { CrawlConfigSchema, type CrawlConfig } from "../crawler/config";
import { RULES_VERSION } from "../crawler/rules/registry";
import { SCORING_VERSION } from "../crawler/scoring";
import { normalizeOrigin, normalizeUrl, originOf } from "../crawler/url";
import { checkUrlPolicy } from "../crawler/safe-fetch";
import { getEnv } from "../lib/env.server";
import { enqueueCrawl } from "../lib/queue.server";
import type { ShopContext } from "../lib/shop-context.server";

export class CommandError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const ACTIVE = ["QUEUED", "RUNNING", "CANCELLING"] as const;

/** Resolve (or register) the site for an origin according to verification policy. */
export async function resolveSite(ctx: ShopContext, rawUrl: string): Promise<Site> {
  const env = getEnv();
  const origin = normalizeOrigin(rawUrl);
  if (!origin) throw new CommandError("INVALID_URL", "Enter a valid storefront URL, e.g. https://example.com");
  const u = new URL(origin);
  const policy = checkUrlPolicy(u, env.CRAWLER_ALLOW_PRIVATE_HOSTS);
  if (policy) throw new CommandError("URL_NOT_ALLOWED", `This URL can't be audited: ${policy.message}.`);

  const [existing] = await db.select().from(sites).where(and(eq(sites.shopId, ctx.shop.id), eq(sites.origin, origin)));
  if (existing) return existing;

  const isLocal = /^(localhost|127\.|\[::1\])/.test(u.host);
  let verification: Site["verification"];
  if (ctx.mode === "standalone") verification = isLocal ? "DEV_FIXTURE" : "UNVERIFIED_PUBLIC";
  else if (env.ALLOW_UNVERIFIED_ORIGINS) verification = "UNVERIFIED_PUBLIC";
  else {
    throw new CommandError(
      "ORIGIN_NOT_VERIFIED",
      `${origin} is not one of this store's domains. Audits are limited to domains connected to the installed store.`,
      403,
    );
  }
  const [row] = await db.insert(sites).values({ shopId: ctx.shop.id, origin, verification }).onConflictDoNothing().returning();
  if (row) return row;
  const [again] = await db.select().from(sites).where(and(eq(sites.shopId, ctx.shop.id), eq(sites.origin, origin)));
  return again;
}

export const StartAuditInput = z.object({
  url: z.string().min(1, "Enter your storefront URL").max(500),
  config: CrawlConfigSchema.partial().default({}),
});

async function activeRunFor(siteId: string) {
  const [r] = await db.select().from(crawlRuns).where(and(eq(crawlRuns.siteId, siteId), inArray(crawlRuns.status, [...ACTIVE]))).orderBy(desc(crawlRuns.createdAt)).limit(1);
  return r ?? null;
}

async function createRun(ctx: ShopContext, site: Site, mode: "FULL" | "SINGLE_URL", config: CrawlConfig) {
  const existing = await activeRunFor(site.id);
  if (existing) return { run: existing, created: false };
  try {
    const run = await db.transaction(async (tx) => {
      const [r] = await tx.insert(crawlRuns).values({ shopId: ctx.shop.id, siteId: site.id, mode, config, rulesVersion: RULES_VERSION, scoringVersion: SCORING_VERSION }).returning();
      await tx.insert(jobs).values({ shopId: ctx.shop.id, type: mode === "FULL" ? "crawl" : "recheck", idempotencyKey: `crawl:${r.id}`, refId: r.id, total: config.maxUrls });
      await tx.insert(auditLogs).values({ shopId: ctx.shop.id, actor: ctx.actor, action: mode === "FULL" ? "crawl.started" : "crawl.recheck", target: r.id, details: { origin: site.origin, config } });
      return r;
    });
    await enqueueCrawl({ runId: run.id, shopId: ctx.shop.id }, "start");
    return { run, created: true };
  } catch (err) {
    // Partial unique index: another request created the active run first.
    const again = await activeRunFor(site.id);
    if (again) return { run: again, created: false };
    throw err;
  }
}

export async function startAudit(ctx: ShopContext, input: z.infer<typeof StartAuditInput>) {
  const site = await resolveSite(ctx, input.url);
  const config = CrawlConfigSchema.parse(input.config);
  return createRun(ctx, site, "FULL", { ...config, seeds: [] });
}

export async function recheckUrl(ctx: ShopContext, url: string) {
  const n = normalizeUrl(url);
  if (!n) throw new CommandError("INVALID_URL", "Invalid URL");
  const site = await resolveSite(ctx, originOf(n));
  const config = CrawlConfigSchema.parse({ maxUrls: 1, maxDepth: 0, renderBudget: 1, checkExternalLinks: false, seeds: [n] });
  return createRun(ctx, site, "SINGLE_URL", config);
}

export async function cancelRun(ctx: ShopContext, runId: string) {
  const [r] = await db
    .update(crawlRuns)
    .set({ status: "CANCELLING" })
    .where(and(eq(crawlRuns.id, runId), eq(crawlRuns.shopId, ctx.shop.id), inArray(crawlRuns.status, ["QUEUED", "RUNNING"])))
    .returning();
  if (!r) throw new CommandError("NOT_CANCELLABLE", "This audit is not running.", 409);
  await db.insert(auditLogs).values({ shopId: ctx.shop.id, actor: ctx.actor, action: "crawl.cancel_requested", target: runId });
  return r;
}

export async function resumeRun(ctx: ShopContext, runId: string) {
  const [r] = await db
    .update(crawlRuns)
    .set({ status: "QUEUED", finishedAt: null, error: null })
    .where(and(eq(crawlRuns.id, runId), eq(crawlRuns.shopId, ctx.shop.id), inArray(crawlRuns.status, ["CANCELLED", "FAILED"])))
    .returning();
  if (!r) throw new CommandError("NOT_RESUMABLE", "Only cancelled or failed audits can be resumed (or another audit is already active).", 409);
  await db.update(jobs).set({ status: "QUEUED", finishedAt: null, error: null }).where(and(eq(jobs.refId, runId), eq(jobs.shopId, ctx.shop.id)));
  await db.insert(auditLogs).values({ shopId: ctx.shop.id, actor: ctx.actor, action: "crawl.resumed", target: runId });
  await enqueueCrawl({ runId, shopId: ctx.shop.id }, `resume-${Date.now()}`);
  return r;
}
