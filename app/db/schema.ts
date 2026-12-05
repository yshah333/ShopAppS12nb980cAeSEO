/**
 * Database schema (Drizzle ORM, PostgreSQL).
 *
 * Tenancy rule: every merchant-owned table carries `shop_id`; services in
 * app/services/* always filter by the authenticated shop. See DATABASE_SCHEMA.md.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => randomUUID());
const createdAt = () =>
  timestamp("created_at", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });

// ---------------------------------------------------------------------------
// Shopify session storage — column names are dictated by
// @shopify/shopify-app-session-storage-drizzle. Tokens are encrypted at rest
// by app/lib/encrypted-session-storage.server.ts before reaching this table.
// ---------------------------------------------------------------------------
export const sessionTable = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    shop: text("shop").notNull(),
    state: text("state").notNull(),
    isOnline: boolean("isOnline").default(false).notNull(),
    scope: text("scope"),
    expires: timestamp("expires", { mode: "date" }),
    accessToken: text("accessToken").notNull(),
    userId: bigint("userId", { mode: "number" }),
    firstName: text("firstName"),
    lastName: text("lastName"),
    email: text("email"),
    accountOwner: boolean("accountOwner"),
    locale: text("locale"),
    collaborator: boolean("collaborator"),
    emailVerified: boolean("emailVerified"),
    refreshToken: text("refreshToken"),
    refreshTokenExpires: timestamp("refreshTokenExpires", { mode: "date" }),
  },
  (t) => [index("session_shop_idx").on(t.shop)],
);

// ---------------------------------------------------------------------------
// Tenants
// ---------------------------------------------------------------------------
export const operatingModeEnum = pgEnum("operating_mode", [
  "AUDIT_ONLY",
  "PREVIEW_APPROVAL",
  "LIVE_OPTIMIZATION",
]);
export const installStateEnum = pgEnum("install_state", [
  "INSTALLED",
  "UNINSTALLED",
  "DEV_STANDALONE",
]);

export const shops = pgTable("shop", {
  id: id(),
  domain: text("domain").notNull().unique(),
  name: text("name"),
  installState: installStateEnum("install_state").notNull().default("INSTALLED"),
  operatingMode: operatingModeEnum("operating_mode")
    .notNull()
    .default("AUDIT_ONLY"),
  timezone: text("timezone"),
  currencyCode: text("currency_code"),
  planName: text("plan_name"),
  primaryDomainUrl: text("primary_domain_url"),
  apiVersion: text("api_version"),
  grantedScopes: text("granted_scopes"),
  capabilities: jsonb("capabilities"),
  capabilitiesAt: ts("capabilities_at"),
  installedAt: ts("installed_at").notNull().defaultNow(),
  uninstalledAt: ts("uninstalled_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const originVerificationEnum = pgEnum("origin_verification", [
  "SHOPIFY_DOMAIN",
  "UNVERIFIED_PUBLIC",
  "DEV_FIXTURE",
]);

export const sites = pgTable(
  "site",
  {
    id: id(),
    shopId: text("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    origin: text("origin").notNull(),
    label: text("label"),
    verification: originVerificationEnum("verification").notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    themeName: text("theme_name"),
    themeInfo: jsonb("theme_info"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("site_shop_origin_uq").on(t.shopId, t.origin),
    index("site_shop_idx").on(t.shopId),
  ],
);

// ---------------------------------------------------------------------------
// Crawling
// ---------------------------------------------------------------------------
export const crawlStatusEnum = pgEnum("crawl_status", [
  "QUEUED",
  "RUNNING",
  "CANCELLING",
  "CANCELLED",
  "COMPLETED",
  "PARTIAL",
  "FAILED",
]);
export const crawlModeEnum = pgEnum("crawl_mode", ["FULL", "SINGLE_URL"]);

export const crawlRuns = pgTable(
  "crawl_run",
  {
    id: id(),
    shopId: text("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    mode: crawlModeEnum("mode").notNull().default("FULL"),
    status: crawlStatusEnum("status").notNull().default("QUEUED"),
    config: jsonb("config").notNull(),
    rulesVersion: text("rules_version").notNull(),
    scoringVersion: text("scoring_version").notNull(),
    preflightDone: boolean("preflight_done").notNull().default(false),
    urlsDiscovered: integer("urls_discovered").notNull().default(0),
    urlsFetched: integer("urls_fetched").notNull().default(0),
    urlsFailed: integer("urls_failed").notNull().default(0),
    urlsSkipped: integer("urls_skipped").notNull().default(0),
    pagesRendered: integer("pages_rendered").notNull().default(0),
    phase: text("phase"), // preflight | crawling | verifying_links | finalizing
    robotsTxt: jsonb("robots_txt"),
    sitemapSummary: jsonb("sitemap_summary"),
    discoveryFiles: jsonb("discovery_files"),
    aiCrawlerAccess: jsonb("ai_crawler_access"),
    siteFacts: jsonb("site_facts"),
    error: text("error"),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("crawl_run_shop_created_idx").on(t.shopId, t.createdAt),
    index("crawl_run_site_status_idx").on(t.siteId, t.status),
    // Only one active crawl per site: concurrent "Start audit" requests cannot
    // create duplicate runs (enforced by PostgreSQL, not just the UI).
    uniqueIndex("crawl_run_one_active_per_site")
      .on(t.siteId)
      .where(sql`status IN ('QUEUED','RUNNING','CANCELLING')`),
  ],
);

export const urlStateEnum = pgEnum("url_state", [
  "DISCOVERED",
  "QUEUED",
  "FETCHING",
  "PARSED",
  "SKIPPED",
  "FAILED",
]);

export const crawlUrls = pgTable(
  "crawl_url",
  {
    id: id(),
    shopId: text("shop_id").notNull(),
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    normalizedUrl: text("normalized_url").notNull(),
    pageType: text("page_type").notNull(),
    locale: text("locale"),
    depth: integer("depth").notNull(),
    priority: integer("priority").notNull().default(0),
    source: text("source").notNull(), // seed | sitemap | link
    inSitemap: boolean("in_sitemap").notNull().default(false),
    state: urlStateEnum("state").notNull().default("DISCOVERED"),
    skipReason: text("skip_reason"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("crawl_url_run_norm_uq").on(t.runId, t.normalizedUrl),
    index("crawl_url_run_state_idx").on(t.runId, t.state, t.priority),
    index("crawl_url_shop_idx").on(t.shopId),
  ],
);

export const pageSnapshots = pgTable(
  "page_snapshot",
  {
    id: id(),
    shopId: text("shop_id").notNull(),
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    urlId: text("url_id")
      .notNull()
      .unique()
      .references(() => crawlUrls.id, { onDelete: "cascade" }),
    normalizedUrl: text("normalized_url").notNull(),
    pageType: text("page_type").notNull(),
    statusCode: integer("status_code"),
    finalUrl: text("final_url"),
    redirectChain: jsonb("redirect_chain"),
    contentType: text("content_type"),
    bytes: integer("bytes"),
    timingMs: integer("timing_ms"),
    headers: jsonb("headers"),
    indexability: text("indexability").notNull(),
    title: text("title"),
    metaDescription: text("meta_description"),
    canonical: text("canonical"),
    h1: text("h1"),
    wordCount: integer("word_count"),
    contentHash: text("content_hash"),
    extraction: jsonb("extraction"),
    rendered: jsonb("rendered"),
    checks: jsonb("checks"),
    scoreOverall: doublePrecision("score_overall"),
    scoreTechnical: doublePrecision("score_technical"),
    scoreOnPage: doublePrecision("score_on_page"),
    scoreGeo: doublePrecision("score_geo"),
    scoreDetail: jsonb("score_detail"),
    fetchedAt: ts("fetched_at").notNull().defaultNow(),
  },
  (t) => [
    index("page_snapshot_run_type_idx").on(t.runId, t.pageType),
    index("page_snapshot_shop_idx").on(t.shopId),
  ],
);

export const linkEdges = pgTable(
  "link_edge",
  {
    id: id(),
    shopId: text("shop_id").notNull(),
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    sourceUrlId: text("source_url_id").notNull(),
    targetUrl: text("target_url").notNull(),
    internal: boolean("internal").notNull(),
    anchor: text("anchor"),
    rel: text("rel"),
    navigational: boolean("navigational").notNull().default(false),
    targetStatus: integer("target_status"),
    targetOutcome: text("target_outcome"), // ok | redirect | broken | timeout | blocked | unchecked
  },
  (t) => [
    uniqueIndex("link_edge_run_src_tgt_uq").on(
      t.runId,
      t.sourceUrlId,
      t.targetUrl,
    ),
    index("link_edge_run_target_idx").on(t.runId, t.targetUrl),
    index("link_edge_shop_idx").on(t.shopId),
  ],
);

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------
export const issueStateEnum = pgEnum("issue_state", [
  "OPEN",
  "RESOLVED",
  "IGNORED",
]);

export const issues = pgTable(
  "issue",
  {
    id: id(),
    shopId: text("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(),
    ruleId: text("rule_id").notNull(),
    ruleVersion: integer("rule_version").notNull(),
    category: text("category").notNull(),
    severity: text("severity").notNull(),
    url: text("url").notNull(),
    pageType: text("page_type").notNull(),
    element: text("element"),
    observed: text("observed"),
    expected: text("expected"),
    evidence: jsonb("evidence"),
    confidence: text("confidence").notNull().default("high"),
    state: issueStateEnum("state").notNull().default("OPEN"),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    lastCheckedAt: ts("last_checked_at").notNull().defaultNow(),
    resolvedAt: ts("resolved_at"),
    firstRunId: text("first_run_id").notNull(),
    lastRunId: text("last_run_id").notNull(),
  },
  (t) => [
    uniqueIndex("issue_shop_fp_uq").on(t.shopId, t.fingerprint),
    index("issue_shop_site_state_idx").on(
      t.shopId,
      t.siteId,
      t.state,
      t.severity,
    ),
    index("issue_shop_rule_idx").on(t.shopId, t.ruleId),
  ],
);

export const runIssues = pgTable(
  "run_issue",
  {
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    issueId: text("issue_id")
      .notNull()
      .references(() => issues.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.runId, t.issueId] })],
);

export const scoreSnapshots = pgTable(
  "score_snapshot",
  {
    id: id(),
    shopId: text("shop_id").notNull(),
    runId: text("run_id")
      .notNull()
      .references(() => crawlRuns.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(), // store | template:<pageType>
    pagesScored: integer("pages_scored").notNull(),
    overall: doublePrecision("overall"),
    technical: doublePrecision("technical"),
    onPage: doublePrecision("on_page"),
    geo: doublePrecision("geo"),
    detail: jsonb("detail"),
    scoringVersion: text("scoring_version").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("score_snapshot_run_scope_uq").on(t.runId, t.scope),
    index("score_snapshot_shop_created_idx").on(t.shopId, t.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------
export const jobStatusEnum = pgEnum("job_status", [
  "QUEUED",
  "RUNNING",
  "COMPLETED",
  "PARTIAL",
  "FAILED",
  "CANCELLED",
]);

export const jobs = pgTable(
  "job",
  {
    id: id(),
    shopId: text("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    status: jobStatusEnum("status").notNull().default("QUEUED"),
    idempotencyKey: text("idempotency_key").notNull(),
    refId: text("ref_id"),
    total: integer("total"),
    processed: integer("processed").notNull().default(0),
    failed: integer("failed").notNull().default(0),
    error: text("error"),
    createdAt: createdAt(),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
  },
  (t) => [
    uniqueIndex("job_shop_idem_uq").on(t.shopId, t.idempotencyKey),
    index("job_shop_status_idx").on(t.shopId, t.status),
  ],
);

export const auditLogs = pgTable(
  "audit_log",
  {
    id: id(),
    shopId: text("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    target: text("target"),
    details: jsonb("details"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_shop_created_idx").on(t.shopId, t.createdAt)],
);

export const webhookEvents = pgTable(
  "webhook_event",
  {
    id: text("id").primaryKey(), // X-Shopify-Event-Id (dedupe key)
    shop: text("shop").notNull(),
    topic: text("topic").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
  },
  (t) => [index("webhook_event_shop_topic_idx").on(t.shop, t.topic)],
);

export type Shop = typeof shops.$inferSelect;
export type Site = typeof sites.$inferSelect;
export type CrawlRun = typeof crawlRuns.$inferSelect;
export type CrawlUrl = typeof crawlUrls.$inferSelect;
export type PageSnapshot = typeof pageSnapshots.$inferSelect;
export type Issue = typeof issues.$inferSelect;
