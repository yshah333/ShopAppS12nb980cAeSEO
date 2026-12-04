import { z } from "zod";

/** Validated crawl configuration (02.01). Limits are server-enforced. */
export const CrawlConfigSchema = z.object({
  maxUrls: z.coerce.number().int().min(1).max(5000).default(250),
  maxDepth: z.coerce.number().int().min(0).max(10).default(5),
  concurrency: z.coerce.number().int().min(1).max(8).default(3),
  requestsPerSecond: z.coerce.number().min(0.2).max(10).default(2),
  renderBudget: z.coerce.number().int().min(0).max(50).default(12),
  checkExternalLinks: z.coerce.boolean().default(true),
  maxExternalChecks: z.coerce.number().int().min(0).max(500).default(100),
  maxInternalChecks: z.coerce.number().int().min(0).max(2000).default(300),
  maxSitemapUrls: z.coerce.number().int().min(0).max(50_000).default(20_000),
  excludePatterns: z.array(z.string().max(200)).max(50).default([]),
  seeds: z.array(z.string().url()).max(50).default([]),
});
export type CrawlConfig = z.infer<typeof CrawlConfigSchema>;
export const DEFAULT_CRAWL_CONFIG: CrawlConfig = CrawlConfigSchema.parse({});
