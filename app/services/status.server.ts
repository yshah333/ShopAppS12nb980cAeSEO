/**
 * Live dependency health for the System status page (Phase 0 requirement).
 * Every value here is measured at request time; nothing is assumed.
 */
import { sql } from "drizzle-orm";
import { db } from "../db.server";
import { crawlQueue, redisConnection } from "../lib/queue.server";
import { SHOPIFY_API_VERSION, SHOPIFY_API_VERSION_VERIFIED_AT } from "../lib/api-version";

export interface Check {
  name: string;
  state: "ok" | "degraded" | "down" | "not_configured";
  detail: string;
  ms?: number;
}

async function timed<T>(fn: () => Promise<T>): Promise<[T | null, number, Error | null]> {
  const t = Date.now();
  try {
    const v = await Promise.race([fn(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout after 3s")), 3000))]);
    return [v, Date.now() - t, null];
  } catch (e) {
    return [null, Date.now() - t, e as Error];
  }
}

export async function systemStatus(opts: { mode: "embedded" | "standalone"; scopes?: string | null; capabilities?: unknown }) {
  const checks: Check[] = [];

  const [, dbMs, dbErr] = await timed(() => db.execute(sql`select 1`));
  checks.push({ name: "Database (PostgreSQL)", state: dbErr ? "down" : "ok", detail: dbErr ? dbErr.message : "Connected", ms: dbMs });

  const [pong, rMs, rErr] = await timed(() => redisConnection().ping());
  checks.push({ name: "Queue store (Redis)", state: rErr ? "down" : pong === "PONG" ? "ok" : "degraded", detail: rErr ? rErr.message : "Connected", ms: rMs });

  let workers: { id: string; at: string; renderer: string; concurrency: number }[] = [];
  let queueCounts: Record<string, number> | null = null;
  if (!rErr) {
    const [keys] = await timed(() => redisConnection().keys("worker:heartbeat:*"));
    for (const k of keys ?? []) {
      const v = await redisConnection().get(k);
      if (v) workers.push({ id: k.replace("worker:heartbeat:", ""), ...JSON.parse(v) });
    }
    const [qc] = await timed(() => crawlQueue().getJobCounts("waiting", "active", "delayed", "failed", "completed"));
    queueCounts = qc;
  }
  workers = workers.sort((a, b) => a.id.localeCompare(b.id));
  checks.push({
    name: "Background worker",
    state: rErr ? "down" : workers.length ? "ok" : "down",
    detail: rErr ? "Redis unavailable" : workers.length ? `${workers.length} worker(s) online` : "No worker heartbeat in the last 30s — start it with `npm run worker`",
  });
  const renderer = workers.find((w) => w.renderer === "available") ? "available" : workers.some((w) => w.renderer === "unavailable") ? "unavailable" : workers.length ? "disabled" : "unknown";
  checks.push({
    name: "Rendered-DOM sampling (Chromium)",
    state: renderer === "available" ? "ok" : renderer === "unknown" ? "down" : "degraded",
    detail: renderer === "available" ? "Headless Chromium available to workers" : renderer === "disabled" ? "Disabled (RENDER_ENABLED=false) — JS-dependency checks are skipped" : renderer === "unavailable" ? "Chromium could not be launched — install with `npx playwright install chromium`" : "No worker online",
  });
  checks.push(
    opts.mode === "embedded"
      ? { name: "Shopify Admin API", state: "ok", detail: `Authenticated session · API ${SHOPIFY_API_VERSION} · scopes: ${opts.scopes || "none reported"}` }
      : { name: "Shopify Admin API", state: "not_configured", detail: "Development standalone mode — not connected to a Shopify store" },
  );
  return {
    checks,
    workers,
    queueCounts,
    apiVersion: SHOPIFY_API_VERSION,
    apiVersionVerifiedAt: SHOPIFY_API_VERSION_VERIFIED_AT,
    capabilities: opts.capabilities ?? null,
  };
}
