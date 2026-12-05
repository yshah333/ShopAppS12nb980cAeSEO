/**
 * Validated runtime configuration. Fails fast on unsafe combinations.
 */
import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  // Development-only: run the UI outside Shopify Admin against a local dev shop.
  DEV_STANDALONE: bool,
  // Development/test-only: allow the crawler to reach loopback/private hosts (fixture store).
  CRAWLER_ALLOW_PRIVATE_HOSTS: bool,
  // Development-only: route crawler traffic through the HTTPS_PROXY of a restricted sandbox.
  CRAWLER_USE_HTTPS_PROXY: bool,
  // Production gate: allow audits of public URLs not verified against the installed shop's domains.
  ALLOW_UNVERIFIED_ORIGINS: bool,
  RENDER_ENABLED: bool,
  RENDER_BROWSER_PATH: z.string().optional(),
  // 32-byte key, base64. Required in production for token encryption at rest.
  ENCRYPTION_KEY: z.string().optional(),
  CRAWLER_USER_AGENT: z
    .string()
    .default("SEOGEOAuditBot/0.1 (+read-only storefront audit)"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const msg = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${msg}`);
  }
  const env = parsed.data;
  const isProd = env.NODE_ENV === "production";
  if (isProd && env.DEV_STANDALONE) {
    throw new Error(
      "DEV_STANDALONE=true is refused when NODE_ENV=production (it bypasses Shopify authentication).",
    );
  }
  if (isProd && env.CRAWLER_ALLOW_PRIVATE_HOSTS) {
    throw new Error(
      "CRAWLER_ALLOW_PRIVATE_HOSTS=true is refused when NODE_ENV=production (SSRF protection).",
    );
  }
  if (isProd && env.CRAWLER_USE_HTTPS_PROXY) {
    throw new Error("CRAWLER_USE_HTTPS_PROXY=true is refused when NODE_ENV=production (weakens connect-time SSRF checks).");
  }
  if (isProd && !env.ENCRYPTION_KEY) {
    throw new Error("ENCRYPTION_KEY is required in production.");
  }
  cached = env;
  return env;
}

export const isDevStandalone = () => getEnv().DEV_STANDALONE;

export function crawlerProxyUrl(): string | undefined {
  return getEnv().CRAWLER_USE_HTTPS_PROXY ? process.env.HTTPS_PROXY || process.env.https_proxy || undefined : undefined;
}
