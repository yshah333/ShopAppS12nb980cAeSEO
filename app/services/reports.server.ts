/**
 * Read models for the UI. Every function takes the authenticated shopId and
 * filters by it (tenant isolation, N01). Nothing here is fabricated: values
 * that were not measured are returned as null and rendered as "not measured".
 */
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db.server";
import {
  auditLogs,
  crawlRuns,
  crawlUrls,
  issues,
  jobs,
  pageSnapshots,
  scoreSnapshots,
  sites,
  type CrawlRun,
  type Site,
} from "../db/schema";
import { CATEGORY_LABEL, RULE_BY_ID, RULES, type Category } from "../crawler/rules/registry";

export const DONE = ["COMPLETED", "PARTIAL"] as const;
export const ACTIVE = ["QUEUED", "RUNNING", "CANCELLING"] as const;

export async function listSites(shopId: string): Promise<Site[]> {
  return db.select().from(sites).where(eq(sites.shopId, shopId)).orderBy(desc(sites.isPrimary), asc(sites.createdAt));
}

/** Current site: explicit ?site=, else primary, else most recently audited. */
export async function currentSite(shopId: string, siteId?: string | null): Promise<Site | null> {
  const all = await listSites(shopId);
  if (!all.length) return null;
  if (siteId) {
    const s = all.find((x) => x.id === siteId);
    if (s) return s;
  }
  const [recent] = await db
    .select({ siteId: crawlRuns.siteId })
    .from(crawlRuns)
    .where(eq(crawlRuns.shopId, shopId))
    .orderBy(desc(crawlRuns.createdAt))
    .limit(1);
  return all.find((s) => s.id === recent?.siteId) ?? all.find((s) => s.isPrimary) ?? all[0];
}

export async function latestRun(shopId: string, siteId: string, opts: { done?: boolean; full?: boolean } = {}) {
  const conds: SQL[] = [eq(crawlRuns.shopId, shopId), eq(crawlRuns.siteId, siteId)];
  if (opts.done) conds.push(inArray(crawlRuns.status, [...DONE]));
  if (opts.full) conds.push(eq(crawlRuns.mode, "FULL"));
  const [r] = await db.select().from(crawlRuns).where(and(...conds)).orderBy(desc(crawlRuns.createdAt)).limit(1);
  return r ?? null;
}

export async function activeRun(shopId: string, siteId: string) {
  const [r] = await db
    .select()
    .from(crawlRuns)
    .where(and(eq(crawlRuns.shopId, shopId), eq(crawlRuns.siteId, siteId), inArray(crawlRuns.status, [...ACTIVE])))
    .orderBy(desc(crawlRuns.createdAt))
    .limit(1);
  return r ?? null;
}

export function runProgress(r: CrawlRun) {
  const cfg = r.config as { maxUrls?: number };
  const limit = cfg.maxUrls ?? 0;
  const done = r.urlsFetched + r.urlsFailed;
  const target = Math.min(limit, Math.max(r.urlsDiscovered - r.urlsSkipped, done));
  return {
    status: r.status,
    phase: r.phase,
    fetched: r.urlsFetched,
    failed: r.urlsFailed,
    skipped: r.urlsSkipped,
    discovered: r.urlsDiscovered,
    rendered: r.pagesRendered,
    limit,
    target,
    done,
  };
}

// ---------------------------------------------------------------------------
export async function scoresForRun(shopId: string, runId: string) {
  const rows = await db.select().from(scoreSnapshots).where(and(eq(scoreSnapshots.shopId, shopId), eq(scoreSnapshots.runId, runId)));
  return {
    store: rows.find((r) => r.scope === "store") ?? null,
    templates: rows.filter((r) => r.scope.startsWith("template:")).map((r) => ({ ...r, group: r.scope.replace("template:", "") })),
  };
}

export async function scoreHistory(shopId: string, siteId: string, limit = 20) {
  const rows = await db
    .select({
      runId: crawlRuns.id,
      at: crawlRuns.finishedAt,
      overall: scoreSnapshots.overall,
      technical: scoreSnapshots.technical,
      onPage: scoreSnapshots.onPage,
      geo: scoreSnapshots.geo,
      pages: scoreSnapshots.pagesScored,
      version: scoreSnapshots.scoringVersion,
    })
    .from(scoreSnapshots)
    .innerJoin(crawlRuns, eq(crawlRuns.id, scoreSnapshots.runId))
    .where(and(eq(scoreSnapshots.shopId, shopId), eq(crawlRuns.siteId, siteId), eq(scoreSnapshots.scope, "store")))
    .orderBy(desc(crawlRuns.finishedAt))
    .limit(limit);
  return rows.reverse();
}

export type IssueView = "OPEN" | "NOT_CHECKED" | "RESOLVED" | "IGNORED";

export interface IssueFilters {
  state?: IssueView;
  /** Start of the latest completed full audit; OPEN issues not seen since are "not re-checked". */
  since?: Date | null;
  severity?: string;
  category?: string;
  pageType?: string;
  q?: string;
}

/**
 * Spec 02.04: an open issue whose URL was not re-evaluated by the latest full
 * audit is "not re-checked" (e.g. the URL is no longer crawled). It is shown
 * separately instead of counting as a current finding.
 */
export async function freshnessCutoff(shopId: string, siteId: string): Promise<Date | null> {
  const r = await latestRun(shopId, siteId, { done: true, full: true });
  return r?.startedAt ?? null;
}

function issueConds(shopId: string, siteId: string, f: IssueFilters): SQL[] {
  const view = f.state ?? "OPEN";
  const state = view === "NOT_CHECKED" ? "OPEN" : view;
  const c: SQL[] = [eq(issues.shopId, shopId), eq(issues.siteId, siteId), eq(issues.state, state)];
  if (view === "OPEN" && f.since) c.push(gte(issues.lastSeenAt, f.since));
  if (view === "NOT_CHECKED") c.push(f.since ? lt(issues.lastSeenAt, f.since) : sql`false`);
  if (f.severity) c.push(eq(issues.severity, f.severity));
  if (f.category) c.push(eq(issues.category, f.category));
  if (f.pageType) c.push(eq(issues.pageType, f.pageType));
  if (f.q) c.push(or(ilike(issues.url, `%${f.q}%`), ilike(issues.ruleId, `%${f.q}%`))!);
  return c;
}

/** Issues grouped by rule ("issue types") with affected URL counts. */
export async function issueGroups(shopId: string, siteId: string, f: IssueFilters = {}) {
  const rows = await db
    .select({ ruleId: issues.ruleId, n: count(), lastSeen: sql<Date>`max(${issues.lastSeenAt})`, sample: sql<string>`min(${issues.url})` })
    .from(issues)
    .where(and(...issueConds(shopId, siteId, f)))
    .groupBy(issues.ruleId);
  const sevOrder = { critical: 0, warning: 1, notice: 2 } as const;
  return rows
    .map((r) => ({ ...r, rule: RULE_BY_ID.get(r.ruleId)! }))
    .filter((r) => r.rule)
    .sort((a, b) => sevOrder[a.rule.severity] - sevOrder[b.rule.severity] || b.n - a.n);
}

export async function issueCounts(shopId: string, siteId: string, since: Date | null = null) {
  const rows = await db
    .select({ category: issues.category, severity: issues.severity, n: count() })
    .from(issues)
    .where(and(...issueConds(shopId, siteId, { state: "OPEN", since })))
    .groupBy(issues.category, issues.severity);
  const bySeverity = { critical: 0, warning: 0, notice: 0 } as Record<string, number>;
  const byCategory: Record<string, { critical: number; warning: number; notice: number; total: number }> = {};
  for (const r of rows) {
    bySeverity[r.severity] = (bySeverity[r.severity] ?? 0) + r.n;
    const c = (byCategory[r.category] ??= { critical: 0, warning: 0, notice: 0, total: 0 });
    c[r.severity as "critical" | "warning" | "notice"] += r.n;
    c.total += r.n;
  }
  const [stale] = since
    ? await db.select({ n: count() }).from(issues).where(and(...issueConds(shopId, siteId, { state: "NOT_CHECKED", since })))
    : [{ n: 0 }];
  return { bySeverity, byCategory, total: rows.reduce((a, r) => a + r.n, 0), notChecked: stale?.n ?? 0 };
}

/** Check pass rates per category for the latest run (denominators for the breakdown). */
export async function categoryPassRates(shopId: string, runId: string) {
  const res = await db.execute(sql`
    SELECT c->>'ruleId' AS rule_id, c->>'status' AS status, count(*)::int AS n
    FROM page_snapshot s, jsonb_array_elements(s.checks) c
    WHERE s.shop_id = ${shopId} AND s.run_id = ${runId} AND s.score_overall IS NOT NULL
    GROUP BY 1, 2`);
  const out: Record<string, { pass: number; fail: number; partial: number; applicable: number }> = {};
  for (const row of res.rows as { rule_id: string; status: string; n: number }[]) {
    const def = RULE_BY_ID.get(row.rule_id);
    if (!def || row.status === "na") continue;
    const o = (out[def.category] ??= { pass: 0, fail: 0, partial: 0, applicable: 0 });
    if (row.status === "pass") o.pass += row.n;
    else if (row.status === "fail") o.fail += row.n;
    else if (row.status === "partial") o.partial += row.n;
    o.applicable += row.n;
  }
  return out;
}

export async function listIssues(shopId: string, siteId: string, f: IssueFilters & { ruleId?: string }, page = 1, pageSize = 50) {
  const conds = issueConds(shopId, siteId, f);
  if (f.ruleId) conds.push(eq(issues.ruleId, f.ruleId));
  const [{ total }] = await db.select({ total: count() }).from(issues).where(and(...conds));
  const rows = await db
    .select()
    .from(issues)
    .where(and(...conds))
    .orderBy(asc(issues.url))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { rows, total, page, pageSize };
}

export async function getIssue(shopId: string, issueId: string) {
  const [i] = await db.select().from(issues).where(and(eq(issues.shopId, shopId), eq(issues.id, issueId)));
  return i ?? null;
}

// ---------------------------------------------------------------------------
export interface PageFilters {
  type?: string;
  q?: string;
  sort?: string;
  dir?: "asc" | "desc";
  indexability?: string;
}

const PAGE_SORT = {
  url: pageSnapshots.normalizedUrl,
  overall: pageSnapshots.scoreOverall,
  technical: pageSnapshots.scoreTechnical,
  onpage: pageSnapshots.scoreOnPage,
  geo: pageSnapshots.scoreGeo,
  status: pageSnapshots.statusCode,
  words: pageSnapshots.wordCount,
} as const;

export async function listPages(shopId: string, runId: string, f: PageFilters, page = 1, pageSize = 50) {
  const conds: SQL[] = [eq(pageSnapshots.shopId, shopId), eq(pageSnapshots.runId, runId)];
  if (f.type) {
    const types = f.type === "collection" ? ["collection", "collection_list"] : f.type === "content" ? ["page", "article", "blog"] : [f.type];
    conds.push(inArray(pageSnapshots.pageType, types));
  }
  if (f.indexability) conds.push(eq(pageSnapshots.indexability, f.indexability));
  if (f.q) conds.push(or(ilike(pageSnapshots.normalizedUrl, `%${f.q}%`), ilike(pageSnapshots.title, `%${f.q}%`))!);
  const sortCol = PAGE_SORT[(f.sort as keyof typeof PAGE_SORT) ?? "overall"] ?? pageSnapshots.scoreOverall;
  const order = f.dir === "desc" ? sql`${sortCol} DESC NULLS LAST` : sql`${sortCol} ASC NULLS LAST`;
  const [{ total }] = await db.select({ total: count() }).from(pageSnapshots).where(and(...conds));
  const rows = await db
    .select({
      id: pageSnapshots.id,
      url: pageSnapshots.normalizedUrl,
      pageType: pageSnapshots.pageType,
      status: pageSnapshots.statusCode,
      indexability: pageSnapshots.indexability,
      title: pageSnapshots.title,
      overall: pageSnapshots.scoreOverall,
      technical: pageSnapshots.scoreTechnical,
      onPage: pageSnapshots.scoreOnPage,
      geo: pageSnapshots.scoreGeo,
      words: pageSnapshots.wordCount,
      inSitemap: crawlUrls.inSitemap,
      checks: pageSnapshots.checks,
    })
    .from(pageSnapshots)
    .innerJoin(crawlUrls, eq(crawlUrls.id, pageSnapshots.urlId))
    .where(and(...conds))
    .orderBy(order)
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    rows: rows.map(({ checks, ...r }) => {
      const list = (checks as { status: string }[] | null) ?? [];
      return { ...r, failing: list.filter((c) => c.status === "fail" || c.status === "partial").length };
    }),
    total,
    page,
    pageSize,
  };
}

export async function getPage(shopId: string, snapshotId: string) {
  const [s] = await db
    .select({ snap: pageSnapshots, url: crawlUrls, run: crawlRuns })
    .from(pageSnapshots)
    .innerJoin(crawlUrls, eq(crawlUrls.id, pageSnapshots.urlId))
    .innerJoin(crawlRuns, eq(crawlRuns.id, pageSnapshots.runId))
    .where(and(eq(pageSnapshots.shopId, shopId), eq(pageSnapshots.id, snapshotId)));
  return s ?? null;
}

/** Latest scored snapshot for a URL (for issue → page navigation). */
export async function latestSnapshotForUrl(shopId: string, siteId: string, url: string) {
  const [s] = await db
    .select({ id: pageSnapshots.id })
    .from(pageSnapshots)
    .innerJoin(crawlRuns, eq(crawlRuns.id, pageSnapshots.runId))
    .where(and(eq(pageSnapshots.shopId, shopId), eq(crawlRuns.siteId, siteId), eq(pageSnapshots.normalizedUrl, url)))
    .orderBy(desc(pageSnapshots.fetchedAt))
    .limit(1);
  return s?.id ?? null;
}

export async function indexabilityDistribution(shopId: string, runId: string) {
  return db
    .select({ indexability: pageSnapshots.indexability, n: count() })
    .from(pageSnapshots)
    .where(and(eq(pageSnapshots.shopId, shopId), eq(pageSnapshots.runId, runId)))
    .groupBy(pageSnapshots.indexability);
}

export async function pageTypeCounts(shopId: string, runId: string) {
  return db
    .select({ pageType: pageSnapshots.pageType, n: count(), scored: sql<number>`count(${pageSnapshots.scoreOverall})::int` })
    .from(pageSnapshots)
    .where(and(eq(pageSnapshots.shopId, shopId), eq(pageSnapshots.runId, runId)))
    .groupBy(pageSnapshots.pageType);
}

/** Aggregate GEO dimension scores across scored pages of a run. */
export async function geoDimensions(shopId: string, runId: string) {
  const rows = await db
    .select({ detail: pageSnapshots.scoreDetail, pageType: pageSnapshots.pageType })
    .from(pageSnapshots)
    .where(and(eq(pageSnapshots.shopId, shopId), eq(pageSnapshots.runId, runId), isNotNull(pageSnapshots.scoreGeo)));
  const dims: Record<string, { sum: number; n: number; earned: number; possible: number }> = {};
  for (const r of rows) {
    const d = (r.detail as { geo?: { dimensions?: Record<string, { score: number | null; earned: number; possible: number }> } } | null)?.geo?.dimensions ?? {};
    for (const [k, v] of Object.entries(d)) {
      if (v.score === null) continue;
      const o = (dims[k] ??= { sum: 0, n: 0, earned: 0, possible: 0 });
      o.sum += v.score;
      o.n++;
      o.earned += v.earned;
      o.possible += v.possible;
    }
  }
  return Object.fromEntries(Object.entries(dims).map(([k, v]) => [k, { score: Math.round((v.sum / v.n) * 10) / 10, pages: v.n }]));
}

export async function listRuns(shopId: string, siteId: string, limit = 30) {
  return db.select().from(crawlRuns).where(and(eq(crawlRuns.shopId, shopId), eq(crawlRuns.siteId, siteId))).orderBy(desc(crawlRuns.createdAt)).limit(limit);
}

export async function storeScoresForRuns(shopId: string, runIds: string[]) {
  if (!runIds.length) return [];
  return db.select().from(scoreSnapshots).where(and(eq(scoreSnapshots.shopId, shopId), eq(scoreSnapshots.scope, "store"), inArray(scoreSnapshots.runId, runIds)));
}

export async function getRun(shopId: string, runId: string) {
  const [r] = await db.select().from(crawlRuns).where(and(eq(crawlRuns.shopId, shopId), eq(crawlRuns.id, runId)));
  return r ?? null;
}

export async function runUrlStates(shopId: string, runId: string) {
  return db
    .select({ state: crawlUrls.state, reason: crawlUrls.skipReason, n: count() })
    .from(crawlUrls)
    .where(and(eq(crawlUrls.shopId, shopId), eq(crawlUrls.runId, runId)))
    .groupBy(crawlUrls.state, crawlUrls.skipReason);
}

export async function runIssueSummary(shopId: string, runId: string) {
  const res = await db.execute(sql`
    SELECT i.severity, count(*)::int AS n FROM run_issue ri JOIN issue i ON i.id = ri.issue_id
    WHERE ri.run_id = ${runId} AND i.shop_id = ${shopId} GROUP BY i.severity`);
  return Object.fromEntries((res.rows as { severity: string; n: number }[]).map((r) => [r.severity, r.n]));
}

export async function recentActivity(shopId: string, limit = 12) {
  return db.select().from(auditLogs).where(eq(auditLogs.shopId, shopId)).orderBy(desc(auditLogs.createdAt)).limit(limit);
}

export async function recentJobs(shopId: string, limit = 10) {
  return db.select().from(jobs).where(eq(jobs.shopId, shopId)).orderBy(desc(jobs.createdAt)).limit(limit);
}

export const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[];
export { RULES };
