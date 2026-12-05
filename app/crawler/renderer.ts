/**
 * Optional rendered-DOM sampling (C04: "compare rendered DOM for JS-dependent
 * pages"). Uses a headless Chromium via playwright-core. Every browser request
 * passes the same scheme/port/address policy as the raw crawler, so page
 * JavaScript cannot be used to reach private networks (N02). Images, media
 * and fonts are not downloaded.
 */
import dns from "node:dns/promises";
import { checkUrlPolicy, isBlockedAddress } from "./safe-fetch";

export interface RenderResult {
  wordCount: number;
  title: string | null;
  h1Count: number;
  ms: number;
}

export interface Renderer {
  render(url: string): Promise<RenderResult>;
  close(): Promise<void>;
}

type Browser = import("playwright-core").Browser;

export async function createRenderer(opts: {
  executablePath?: string;
  allowPrivateHosts: boolean;
  userAgent: string;
  timeoutMs?: number;
  proxyServer?: string; // development-only egress proxy
}): Promise<Renderer | null> {
  let browser: Browser;
  try {
    const { chromium } = await import("playwright-core");
    browser = await chromium.launch({
      headless: true,
      executablePath: opts.executablePath || undefined,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
      ...(opts.proxyServer ? { proxy: { server: opts.proxyServer } } : {}),
    });
  } catch (err) {
    console.warn("[renderer] unavailable:", (err as Error).message.split("\n")[0]);
    return null;
  }
  const hostCache = new Map<string, boolean>();
  async function hostAllowed(host: string): Promise<boolean> {
    if (opts.allowPrivateHosts) return true;
    if (hostCache.has(host)) return hostCache.get(host)!;
    try {
      const addrs = await dns.lookup(host, { all: true });
      const ok = addrs.length > 0 && addrs.every((a) => !isBlockedAddress(a.address));
      hostCache.set(host, ok);
      return ok;
    } catch {
      hostCache.set(host, false);
      return false;
    }
  }
  return {
    async render(url: string) {
      const started = Date.now();
      const context = await browser.newContext({ userAgent: opts.userAgent, javaScriptEnabled: true });
      try {
        await context.route("**/*", async (route) => {
          const req = route.request();
          if (["image", "media", "font"].includes(req.resourceType())) return route.abort();
          let u: URL;
          try {
            u = new URL(req.url());
          } catch {
            return route.abort();
          }
          if (u.protocol === "data:" || u.protocol === "blob:") return route.continue();
          if (checkUrlPolicy(u, opts.allowPrivateHosts) || !(await hostAllowed(u.hostname))) return route.abort();
          return route.continue();
        });
        const page = await context.newPage();
        await page.goto(url, { waitUntil: "load", timeout: opts.timeoutMs ?? 20_000 });
        await page.waitForLoadState("networkidle", { timeout: 4_000 }).catch(() => undefined);
        const data = await page.evaluate(() => {
          const root = document.querySelector("main, #MainContent, [role=main]") ?? document.body;
          const clone = root.cloneNode(true) as HTMLElement;
          clone.querySelectorAll("script,style,noscript,template,svg,iframe").forEach((n) => n.remove());
          if (root === document.body) clone.querySelectorAll("header,nav,footer,[role=navigation],[role=banner],[role=contentinfo]").forEach((n) => n.remove());
          const text = (clone.textContent ?? "").replace(/\s+/g, " ").trim();
          return {
            words: text ? text.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0,
            title: document.title || null,
            h1: document.querySelectorAll("h1").length,
          };
        });
        return { wordCount: data.words, title: data.title, h1Count: data.h1, ms: Date.now() - started };
      } finally {
        await context.close().catch(() => undefined);
      }
    },
    async close() {
      await browser.close().catch(() => undefined);
    },
  };
}
