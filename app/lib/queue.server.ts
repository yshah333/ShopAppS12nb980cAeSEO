/**
 * BullMQ producer. Jobs are durable in Redis; authoritative progress lives in
 * PostgreSQL (crawl_run / job tables) so the UI never depends on queue state.
 */
import { Queue } from "bullmq";
import { Redis } from "ioredis";

export const CRAWL_QUEUE = "crawl";

declare global {
  // eslint-disable-next-line no-var
  var __crawlQueue: Queue | undefined;
  // eslint-disable-next-line no-var
  var __redis: Redis | undefined;
}

export function redisConnection(): Redis {
  if (!globalThis.__redis) {
    globalThis.__redis = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379", {
      maxRetriesPerRequest: null,
      enableOfflineQueue: false,
      lazyConnect: false,
    });
    globalThis.__redis.on("error", () => undefined); // surfaced via health checks
  }
  return globalThis.__redis;
}

export function crawlQueue(): Queue {
  if (!globalThis.__crawlQueue) {
    globalThis.__crawlQueue = new Queue(CRAWL_QUEUE, {
      connection: redisConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 15_000 },
        removeOnComplete: { age: 7 * 24 * 3600, count: 1000 },
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    });
  }
  return globalThis.__crawlQueue;
}

export interface CrawlJobData {
  runId: string;
  shopId: string;
}

export async function enqueueCrawl(data: CrawlJobData, attemptKey: string) {
  // jobId is unique per (run, start/resume attempt); duplicate submits of the
  // same attempt are ignored by BullMQ.
  await crawlQueue().add("crawl", data, { jobId: `${data.runId}--${attemptKey}` });
}
