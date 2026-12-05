/**
 * SSRF-hardened HTTP client for the crawler (requirements C09, N02).
 *
 * - http(s) only; ports 80/443 only unless private hosts are allowed (tests).
 * - DNS is resolved inside the socket `lookup` hook and every resolved
 *   address is checked against a block list, so the address that is
 *   validated is the address that is connected to (defeats DNS rebinding).
 * - Redirects are followed manually; every hop is re-validated and recorded.
 * - Response bodies are streamed and capped after decompression.
 * - Hard per-request timeout.
 */
import dns from "node:dns";
import net from "node:net";
import { Agent, ProxyAgent, fetch as undiciFetch, type Dispatcher } from "undici";

export interface SafeFetchOptions {
  userAgent: string;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  allowPrivateHosts?: boolean;
  method?: "GET" | "HEAD";
  accept?: string;
  /**
   * Development-only egress proxy (e.g. a sandbox that only allows HTTPS via a
   * proxy). With a proxy the target is resolved by the proxy, so the address
   * check runs as a DNS pre-check instead of at connect time. Refused in
   * production by env validation.
   */
  proxyUrl?: string;
  /** Called before each hop; return a reason string to refuse it. */
  hopPolicy?: (url: URL) => string | null;
}

export interface RedirectHop {
  url: string;
  status: number;
  location?: string;
}

export type FetchErrorCode =
  | "blocked_address"
  | "blocked_scheme"
  | "blocked_port"
  | "blocked_policy"
  | "timeout"
  | "too_large"
  | "redirect_loop"
  | "too_many_redirects"
  | "network";

export interface SafeFetchResult {
  requestedUrl: string;
  finalUrl: string;
  status: number | null;
  chain: RedirectHop[];
  headers: Record<string, string>;
  contentType: string | null;
  body: string | null;
  bytes: number;
  truncated: boolean;
  timingMs: number; // time to response headers of the final hop
  totalMs: number;
  error?: { code: FetchErrorCode; message: string };
}

// --- address policy ---------------------------------------------------------
const blockList = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blockList.addSubnet(addr, prefix, "ipv4");
for (const [addr, prefix] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
  ["2001:db8::", 32], ["64:ff9b::", 96], ["100::", 64], ["2002::", 16],
] as const) blockList.addSubnet(addr, prefix, "ipv6");

export function isBlockedAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return blockList.check(address, "ipv4");
  if (family === 6) {
    const lower = address.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return blockList.check(mapped[1], "ipv4");
    return blockList.check(address, "ipv6");
  }
  return true; // not an IP literal -> refuse
}

class BlockedAddressError extends Error {
  code = "EBLOCKED";
}

export function guardedLookup(allowPrivate: boolean) {
  return (
    hostname: string,
    options: dns.LookupOptions,
    callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void,
  ) => {
    dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
      if (err) return callback(err, "", 0);
      const list = (addresses as dns.LookupAddress[])
        .filter((a) => allowPrivate || !isBlockedAddress(a.address))
        .sort((a, b) => a.family - b.family); // prefer IPv4, keep IPv6 fallback
      if (list.length === 0) {
        return callback(
          new BlockedAddressError(`Refusing to connect: ${hostname} resolves only to non-public addresses`),
          "",
          0,
        );
      }
      if (options.all) return callback(null, list);
      callback(null, list[0].address, list[0].family);
    });
  };
}

const agents = new Map<string, Dispatcher>();
function agentFor(allowPrivate: boolean, timeoutMs: number, proxyUrl?: string): Dispatcher {
  const key = `${allowPrivate}:${timeoutMs}:${proxyUrl ?? ""}`;
  let a = agents.get(key);
  if (!a && proxyUrl) {
    a = new ProxyAgent({ uri: proxyUrl, headersTimeout: timeoutMs, bodyTimeout: timeoutMs, connections: 16 });
    agents.set(key, a);
  }
  if (!a) {
    a = new Agent({
      connect: { lookup: guardedLookup(allowPrivate) as never, timeout: Math.min(timeoutMs, 10_000) },
      headersTimeout: timeoutMs,
      bodyTimeout: timeoutMs,
      connections: 16,
    });
    agents.set(key, a);
  }
  return a;
}

const KEPT_HEADERS = [
  "content-type", "content-length", "content-encoding", "cache-control", "x-robots-tag",
  "link", "location", "retry-after", "server", "x-shopid", "x-shopify-stage", "powered-by",
  "strict-transport-security", "content-language", "vary", "age", "cf-cache-status",
];

export function checkUrlPolicy(u: URL, allowPrivate: boolean): { code: FetchErrorCode; message: string } | null {
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { code: "blocked_scheme", message: `Scheme ${u.protocol} not allowed` };
  }
  if (!allowPrivate && u.port && u.port !== "80" && u.port !== "443") {
    return { code: "blocked_port", message: `Port ${u.port} not allowed` };
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !allowPrivate && isBlockedAddress(host)) {
    return { code: "blocked_address", message: `Address ${host} is not public` };
  }
  if (!allowPrivate && (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local"))) {
    return { code: "blocked_address", message: `Host ${host} is not public` };
  }
  return null;
}

function isLocalHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") || (net.isIP(h) > 0 && isBlockedAddress(h));
}

async function dnsPreCheck(host: string): Promise<string | null> {
  if (net.isIP(host)) return null; // literals already checked by checkUrlPolicy
  try {
    const addrs = await dns.promises.lookup(host, { all: true, verbatim: true });
    const bad = addrs.find((a) => isBlockedAddress(a.address));
    return bad ? `${host} resolves to non-public address ${bad.address}` : null;
  } catch {
    return null; // the proxy will resolve (and refuse) unknown hosts
  }
}

export async function safeFetch(rawUrl: string, opts: SafeFetchOptions): Promise<SafeFetchResult> {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const maxBytes = opts.maxBytes ?? 5 * 1024 * 1024;
  const maxRedirects = opts.maxRedirects ?? 5;
  const allowPrivate = !!opts.allowPrivateHosts;
  const started = Date.now();
  const chain: RedirectHop[] = [];
  const seen = new Set<string>();
  let current = rawUrl;

  const base: SafeFetchResult = {
    requestedUrl: rawUrl, finalUrl: rawUrl, status: null, chain, headers: {}, contentType: null,
    body: null, bytes: 0, truncated: false, timingMs: 0, totalMs: 0,
  };
  const fail = (code: FetchErrorCode, message: string): SafeFetchResult => ({
    ...base, finalUrl: current, totalMs: Date.now() - started, error: { code, message },
  });

  for (let hop = 0; hop <= maxRedirects; hop++) {
    let u: URL;
    try {
      u = new URL(current);
    } catch {
      return fail("network", `Invalid URL: ${current}`);
    }
    const policy = checkUrlPolicy(u, allowPrivate);
    if (policy) return fail(policy.code, policy.message);
    const custom = opts.hopPolicy?.(u);
    if (custom) return fail("blocked_policy", custom);
    if (opts.proxyUrl && !allowPrivate) {
      const bad = await dnsPreCheck(u.hostname.replace(/^\[|\]$/g, ""));
      if (bad) return fail("blocked_address", bad);
    }
    if (seen.has(u.toString())) {
      return fail("redirect_loop", `Redirect loop at ${u.toString()}`);
    }
    seen.add(u.toString());

    const hopStart = Date.now();
    let res: Awaited<ReturnType<typeof undiciFetch>>;
    try {
      res = await undiciFetch(u, {
        method: opts.method ?? "GET",
        redirect: "manual",
        // Local/private hosts (only reachable when allowed, i.e. tests) bypass the proxy.
        dispatcher: agentFor(allowPrivate, timeoutMs, isLocalHost(u.hostname) ? undefined : opts.proxyUrl),
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "user-agent": opts.userAgent,
          accept: opts.accept ?? "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "accept-encoding": "gzip, deflate, br",
        },
      });
    } catch (err) {
      const e = err as Error & { cause?: Error & { code?: string } };
      if (e.cause instanceof BlockedAddressError || e.cause?.code === "EBLOCKED") {
        return fail("blocked_address", e.cause.message);
      }
      if (e.name === "TimeoutError" || e.name === "AbortError") return fail("timeout", `Timed out after ${timeoutMs}ms`);
      return fail("network", e.cause?.message ?? e.message);
    }
    const ttfb = Date.now() - hopStart;
    const headers: Record<string, string> = {};
    for (const h of KEPT_HEADERS) {
      const v = res.headers.get(h);
      if (v) headers[h] = v.slice(0, 1000);
    }

    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      const location = res.headers.get("location")!;
      chain.push({ url: u.toString(), status: res.status, location });
      await res.body?.cancel().catch(() => undefined);
      let next: string;
      try {
        next = new URL(location, u).toString();
      } catch {
        return fail("network", `Invalid redirect location: ${location}`);
      }
      if (seen.has(next)) {
        current = next;
        return fail("redirect_loop", `Redirect loop: ${u.toString()} -> ${next}`);
      }
      current = next;
      continue;
    }

    // Final hop
    const contentType = res.headers.get("content-type");
    let body: string | null = null;
    let bytes = 0;
    let truncated = false;
    const isText = !contentType || /text\/|xml|json|javascript/i.test(contentType);
    if (opts.method !== "HEAD" && res.body && isText) {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > maxBytes) {
            truncated = true;
            await reader.cancel().catch(() => undefined);
            break;
          }
          chunks.push(value);
        }
      } catch (err) {
        const e = err as Error;
        if (e.name === "TimeoutError" || e.name === "AbortError") return fail("timeout", "Body read timed out");
        return fail("network", e.message);
      }
      body = Buffer.concat(chunks).toString("utf8");
    } else {
      await res.body?.cancel().catch(() => undefined);
    }
    return {
      ...base,
      finalUrl: u.toString(),
      status: res.status,
      headers,
      contentType,
      body,
      bytes,
      truncated,
      timingMs: ttfb,
      totalMs: Date.now() - started,
      ...(truncated ? { error: { code: "too_large" as const, message: `Body exceeded ${maxBytes} bytes; truncated` } } : {}),
    };
  }
  return fail("too_many_redirects", `More than ${maxRedirects} redirects`);
}
