/**
 * Background worker: executes crawl jobs from the BullMQ "crawl" queue.
 * Run with `npm run worker`. Scale horizontally by starting more processes.
 */
import os from "node:os";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { db, pool } from "../app/db.server";
import { crawlerProxyUrl, getEnv } from "../app/lib/env.server";
import { CRAWL_QUEUE, type CrawlJobData } from "../app/lib/queue.server";
import { runCrawl } from "../app/crawler/engine";
import { createRenderer, type Renderer } from "../app/crawler/renderer";

const env = getEnv();
const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const workerId = `${os.hostname()}-${process.pid}`;
const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 2);
const proxyUrl = crawlerProxyUrl();

let renderer: Renderer | null = null;
let rendererState: "disabled" | "available" | "unavailable" = "disabled";
if (env.RENDER_ENABLED) {
  renderer = await createRenderer({
    executablePath: env.RENDER_BROWSER_PATH,
    allowPrivateHosts: env.CRAWLER_ALLOW_PRIVATE_HOSTS,
    userAgent: env.CRAWLER_USER_AGENT,
    proxyServer: proxyUrl,
  });
  rendererState = renderer ? "available" : "unavailable";
}

const log = (msg: string, data?: Record<string, unknown>) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), worker: workerId, msg, ...data }));

const worker = new Worker<CrawlJobData>(
  CRAWL_QUEUE,
  async (job) => {
    const { runId } = job.data;
    // Per-run lock so two workers never process the same run concurrently.
    const lockKey = `lock:crawl-run:${runId}`;
    const got = await connection.set(lockKey, workerId, "PX", 10 * 60_000, "NX");
    if (!got) {
      log("run already locked by another worker; skipping", { runId });
      return;
    }
    const renew = setInterval(() => connection.pexpire(lockKey, 10 * 60_000).catch(() => undefined), 60_000);
    try {
      log("crawl start", { runId, attempt: job.attemptsMade + 1 });
      await runCrawl(runId, {
        db,
        userAgent: env.CRAWLER_USER_AGENT,
        allowPrivateHosts: env.CRAWLER_ALLOW_PRIVATE_HOSTS,
        proxyUrl,
        renderer,
        log,
      });
    } finally {
      clearInterval(renew);
      const owner = await connection.get(lockKey);
      if (owner === workerId) await connection.del(lockKey);
    }
  },
  { connection, concurrency, lockDuration: 120_000, maxStalledCount: 2 },
);

worker.on("failed", (job, err) => log("job failed", { jobId: job?.id, err: err.message }));
worker.on("error", (err) => log("worker error", { err: err.message }));

// Heartbeat for the System status page.
const beat = async () => {
  await connection
    .set(
      `worker:heartbeat:${workerId}`,
      JSON.stringify({ at: new Date().toISOString(), renderer: rendererState, concurrency, pid: process.pid }),
      "EX",
      30,
    )
    .catch(() => undefined);
};
await beat();
const hb = setInterval(beat, 10_000);
log("worker ready", { concurrency, renderer: rendererState, proxy: proxyUrl ? "on (dev)" : "off" });

async function shutdown(signal: string) {
  log("shutting down", { signal });
  clearInterval(hb);
  await worker.close();
  await renderer?.close();
  await connection.quit().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
