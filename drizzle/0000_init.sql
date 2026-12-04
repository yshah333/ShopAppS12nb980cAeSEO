CREATE TYPE "public"."crawl_mode" AS ENUM('FULL', 'SINGLE_URL');--> statement-breakpoint
CREATE TYPE "public"."crawl_status" AS ENUM('QUEUED', 'RUNNING', 'CANCELLING', 'CANCELLED', 'COMPLETED', 'PARTIAL', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."install_state" AS ENUM('INSTALLED', 'UNINSTALLED', 'DEV_STANDALONE');--> statement-breakpoint
CREATE TYPE "public"."issue_state" AS ENUM('OPEN', 'RESOLVED', 'IGNORED');--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('QUEUED', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."operating_mode" AS ENUM('AUDIT_ONLY', 'PREVIEW_APPROVAL', 'LIVE_OPTIMIZATION');--> statement-breakpoint
CREATE TYPE "public"."origin_verification" AS ENUM('SHOPIFY_DOMAIN', 'UNVERIFIED_PUBLIC', 'DEV_FIXTURE');--> statement-breakpoint
CREATE TYPE "public"."url_state" AS ENUM('DISCOVERED', 'QUEUED', 'FETCHING', 'PARSED', 'SKIPPED', 'FAILED');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" text PRIMARY KEY NOT NULL,
	"shop_id" text NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"target" text,
	"details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crawl_run" (
	"id" text PRIMARY KEY NOT NULL,
	"shop_id" text NOT NULL,
	"site_id" text NOT NULL,
	"mode" "crawl_mode" DEFAULT 'FULL' NOT NULL,
	"status" "crawl_status" DEFAULT 'QUEUED' NOT NULL,
	"config" jsonb NOT NULL,
	"rules_version" text NOT NULL,
	"scoring_version" text NOT NULL,
	"preflight_done" boolean DEFAULT false NOT NULL,
	"urls_discovered" integer DEFAULT 0 NOT NULL,
	"urls_fetched" integer DEFAULT 0 NOT NULL,
	"urls_failed" integer DEFAULT 0 NOT NULL,
	"urls_skipped" integer DEFAULT 0 NOT NULL,
	"pages_rendered" integer DEFAULT 0 NOT NULL,
	"phase" text,
	"robots_txt" jsonb,
	"sitemap_summary" jsonb,
	"discovery_files" jsonb,
	"ai_crawler_access" jsonb,
	"site_facts" jsonb,
	"error" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crawl_url" (
	"id" text PRIMARY KEY NOT NULL,
	"shop_id" text NOT NULL,
	"run_id" text NOT NULL,
	"url" text NOT NULL,
	"normalized_url" text NOT NULL,
	"page_type" text NOT NULL,
	"locale" text,
	"depth" integer NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"source" text NOT NULL,
	"in_sitemap" boolean DEFAULT false NOT NULL,
	"state" "url_state" DEFAULT 'DISCOVERED' NOT NULL,
	"skip_reason" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "issue" (
	"id" text PRIMARY KEY NOT NULL,
	"shop_id" text NOT NULL,
	"site_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"rule_id" text NOT NULL,
	"rule_version" integer NOT NULL,
	"category" text NOT NULL,
	"severity" text NOT NULL,
	"url" text NOT NULL,
	"page_type" text NOT NULL,
	"element" text,
	"observed" text,
	"expected" text,
	"evidence" jsonb,
	"confidence" text DEFAULT 'high' NOT NULL,
	"state" "issue_state" DEFAULT 'OPEN' NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"first_run_id" text NOT NULL,
	"last_run_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job" (
	"id" text PRIMARY KEY NOT NULL,
	"shop_id" text NOT NULL,
	"type" text NOT NULL,
	"status" "job_status" DEFAULT 'QUEUED' NOT NULL,
	"idempotency_key" text NOT NULL,
	"ref_id" text,
	"total" integer,
	"processed" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "link_edge" (
	"id" text PRIMARY KEY NOT NULL,
	"shop_id" text NOT NULL,
	"run_id" text NOT NULL,
	"source_url_id" text NOT NULL,
	"target_url" text NOT NULL,
	"internal" boolean NOT NULL,
	"anchor" text,
	"rel" text,
	"navigational" boolean DEFAULT false NOT NULL,
	"target_status" integer,
	"target_outcome" text
);
--> statement-breakpoint
CREATE TABLE "page_snapshot" (
	"id" text PRIMARY KEY NOT NULL,
	"shop_id" text NOT NULL,
	"run_id" text NOT NULL,
	"url_id" text NOT NULL,
	"normalized_url" text NOT NULL,
	"page_type" text NOT NULL,
	"status_code" integer,
	"final_url" text,
	"redirect_chain" jsonb,
	"content_type" text,
	"bytes" integer,
	"timing_ms" integer,
	"headers" jsonb,
	"indexability" text NOT NULL,
	"title" text,
	"meta_description" text,
	"canonical" text,
	"h1" text,
	"word_count" integer,
	"content_hash" text,
	"extraction" jsonb,
	"rendered" jsonb,
	"checks" jsonb,
	"score_overall" double precision,
	"score_technical" double precision,
	"score_on_page" double precision,
	"score_geo" double precision,
	"score_detail" jsonb,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_snapshot_url_id_unique" UNIQUE("url_id")
);
--> statement-breakpoint
CREATE TABLE "run_issue" (
	"run_id" text NOT NULL,
	"issue_id" text NOT NULL,
	CONSTRAINT "run_issue_run_id_issue_id_pk" PRIMARY KEY("run_id","issue_id")
);
--> statement-breakpoint
CREATE TABLE "score_snapshot" (
	"id" text PRIMARY KEY NOT NULL,
	"shop_id" text NOT NULL,
	"run_id" text NOT NULL,
	"scope" text NOT NULL,
	"pages_scored" integer NOT NULL,
	"overall" double precision,
	"technical" double precision,
	"on_page" double precision,
	"geo" double precision,
	"detail" jsonb,
	"scoring_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"state" text NOT NULL,
	"isOnline" boolean DEFAULT false NOT NULL,
	"scope" text,
	"expires" timestamp,
	"accessToken" text,
	"userId" bigint,
	"firstName" text,
	"lastName" text,
	"email" text,
	"accountOwner" boolean,
	"locale" text,
	"collaborator" boolean,
	"emailVerified" boolean,
	"refreshToken" text,
	"refreshTokenExpires" timestamp
);
--> statement-breakpoint
CREATE TABLE "shop" (
	"id" text PRIMARY KEY NOT NULL,
	"domain" text NOT NULL,
	"name" text,
	"install_state" "install_state" DEFAULT 'INSTALLED' NOT NULL,
	"operating_mode" "operating_mode" DEFAULT 'AUDIT_ONLY' NOT NULL,
	"timezone" text,
	"currency_code" text,
	"plan_name" text,
	"primary_domain_url" text,
	"api_version" text,
	"granted_scopes" text,
	"capabilities" jsonb,
	"capabilities_at" timestamp with time zone,
	"installed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uninstalled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_domain_unique" UNIQUE("domain")
);
--> statement-breakpoint
CREATE TABLE "site" (
	"id" text PRIMARY KEY NOT NULL,
	"shop_id" text NOT NULL,
	"origin" text NOT NULL,
	"label" text,
	"verification" "origin_verification" NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"theme_name" text,
	"theme_info" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_event" (
	"id" text PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"topic" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crawl_run" ADD CONSTRAINT "crawl_run_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crawl_run" ADD CONSTRAINT "crawl_run_site_id_site_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."site"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crawl_url" ADD CONSTRAINT "crawl_url_run_id_crawl_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crawl_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue" ADD CONSTRAINT "issue_site_id_site_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."site"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job" ADD CONSTRAINT "job_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_edge" ADD CONSTRAINT "link_edge_run_id_crawl_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crawl_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_snapshot" ADD CONSTRAINT "page_snapshot_run_id_crawl_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crawl_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_snapshot" ADD CONSTRAINT "page_snapshot_url_id_crawl_url_id_fk" FOREIGN KEY ("url_id") REFERENCES "public"."crawl_url"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_issue" ADD CONSTRAINT "run_issue_run_id_crawl_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crawl_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_issue" ADD CONSTRAINT "run_issue_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_snapshot" ADD CONSTRAINT "score_snapshot_run_id_crawl_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crawl_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site" ADD CONSTRAINT "site_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_shop_created_idx" ON "audit_log" USING btree ("shop_id","created_at");--> statement-breakpoint
CREATE INDEX "crawl_run_shop_created_idx" ON "crawl_run" USING btree ("shop_id","created_at");--> statement-breakpoint
CREATE INDEX "crawl_run_site_status_idx" ON "crawl_run" USING btree ("site_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "crawl_run_one_active_per_site" ON "crawl_run" USING btree ("site_id") WHERE status IN ('QUEUED','RUNNING','CANCELLING');--> statement-breakpoint
CREATE UNIQUE INDEX "crawl_url_run_norm_uq" ON "crawl_url" USING btree ("run_id","normalized_url");--> statement-breakpoint
CREATE INDEX "crawl_url_run_state_idx" ON "crawl_url" USING btree ("run_id","state","priority");--> statement-breakpoint
CREATE INDEX "crawl_url_shop_idx" ON "crawl_url" USING btree ("shop_id");--> statement-breakpoint
CREATE UNIQUE INDEX "issue_shop_fp_uq" ON "issue" USING btree ("shop_id","fingerprint");--> statement-breakpoint
CREATE INDEX "issue_shop_site_state_idx" ON "issue" USING btree ("shop_id","site_id","state","severity");--> statement-breakpoint
CREATE INDEX "issue_shop_rule_idx" ON "issue" USING btree ("shop_id","rule_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_shop_idem_uq" ON "job" USING btree ("shop_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "job_shop_status_idx" ON "job" USING btree ("shop_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "link_edge_run_src_tgt_uq" ON "link_edge" USING btree ("run_id","source_url_id","target_url");--> statement-breakpoint
CREATE INDEX "link_edge_run_target_idx" ON "link_edge" USING btree ("run_id","target_url");--> statement-breakpoint
CREATE INDEX "link_edge_shop_idx" ON "link_edge" USING btree ("shop_id");--> statement-breakpoint
CREATE INDEX "page_snapshot_run_type_idx" ON "page_snapshot" USING btree ("run_id","page_type");--> statement-breakpoint
CREATE INDEX "page_snapshot_shop_idx" ON "page_snapshot" USING btree ("shop_id");--> statement-breakpoint
CREATE UNIQUE INDEX "score_snapshot_run_scope_uq" ON "score_snapshot" USING btree ("run_id","scope");--> statement-breakpoint
CREATE INDEX "score_snapshot_shop_created_idx" ON "score_snapshot" USING btree ("shop_id","created_at");--> statement-breakpoint
CREATE INDEX "session_shop_idx" ON "session" USING btree ("shop");--> statement-breakpoint
CREATE UNIQUE INDEX "site_shop_origin_uq" ON "site" USING btree ("shop_id","origin");--> statement-breakpoint
CREATE INDEX "site_shop_idx" ON "site" USING btree ("shop_id");--> statement-breakpoint
CREATE INDEX "webhook_event_shop_topic_idx" ON "webhook_event" USING btree ("shop","topic");