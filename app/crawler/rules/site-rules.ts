/**
 * Cross-page rules evaluated after crawling (C05, C06, L01, 04.02, I10).
 */
import type { CheckResult, Indexability } from "./page-rules";
import type { PageType } from "../url";

export interface SitePage {
  urlId: string;
  url: string;
  pageType: PageType;
  inSitemap: boolean;
  status: number | null;
  chainLength: number;
  indexability: Indexability;
  htmlOk: boolean; // HTML 2xx without redirect
  scorable: boolean; // htmlOk and not a canonicalized duplicate
  title: string | null;
  description: string | null;
  canonical: string | null;
  contentHash: string | null;
  wordCount: number | null;
  hreflang: { hreflang: string; href: string }[];
}

export interface SiteEdge {
  sourceUrlId: string;
  targetUrl: string;
  internal: boolean;
  anchor: string | null;
  navigational: boolean;
  targetStatus: number | null;
  targetOutcome: string | null;
}

export interface TargetVerdict {
  status: number | null;
  outcome: "ok" | "redirect" | "broken" | "timeout" | "blocked" | "unchecked";
  noindex?: boolean;
}

export interface SiteContext {
  pages: SitePage[];
  edges: SiteEdge[];
  targets: Map<string, TargetVerdict>; // verified non-crawled targets (incl. canonical targets)
  crawlComplete: boolean; // every discovered in-scope URL was fetched
}

const push = (m: Map<string, CheckResult[]>, id: string, c: CheckResult) => {
  const list = m.get(id) ?? [];
  list.push(c);
  m.set(id, list);
};

function duplicates(
  pages: SitePage[],
  key: (p: SitePage) => string | null,
  ruleId: string,
  label: string,
  out: Map<string, CheckResult[]>,
) {
  // Group distinct canonical targets only, so variants/collection-scoped URLs
  // that canonicalize to the same page are not reported as duplicates.
  const groups = new Map<string, Map<string, SitePage>>();
  for (const p of pages) {
    const k = key(p);
    if (!k) continue;
    const canonicalKey = p.canonical ?? p.url;
    const g = groups.get(k) ?? new Map<string, SitePage>();
    if (!g.has(canonicalKey)) g.set(canonicalKey, p);
    groups.set(k, g);
  }
  for (const p of pages) {
    const k = key(p);
    if (!k) continue;
    const g = groups.get(k)!;
    if (g.size > 1) {
      const others = [...g.values()].filter((o) => o.urlId !== p.urlId).map((o) => o.url);
      push(out, p.urlId, {
        ruleId,
        status: "fail",
        observed: `${label} shared with ${g.size - 1} other page(s)`,
        expected: `Unique ${label.toLowerCase()}`,
        evidence: { value: k.slice(0, 300), otherUrls: others.slice(0, 20), groupSize: g.size },
      });
    } else {
      push(out, p.urlId, { ruleId, status: "pass" });
    }
  }
}

export function evaluateSite(ctx: SiteContext): Map<string, CheckResult[]> {
  const out = new Map<string, CheckResult[]>();
  const indexable = ctx.pages.filter((p) => p.scorable && p.indexability === "eligible");
  const byUrl = new Map(ctx.pages.map((p) => [p.url, p]));

  duplicates(indexable, (p) => (p.title ? p.title.trim().toLowerCase() : null), "ONP-TITLE-DUPLICATE", "Title", out);
  duplicates(indexable, (p) => (p.description ? p.description.trim().toLowerCase() : null), "ONP-DESC-DUPLICATE", "Meta description", out);
  duplicates(
    indexable,
    (p) => (p.contentHash && (p.wordCount ?? 0) >= 30 ? p.contentHash : null),
    "ONP-CONTENT-DUPLICATE",
    "Main content",
    out,
  );

  // ---- Links ----
  // Links to a canonicalized duplicate count as links to its canonical page.
  const canonicalOf = new Map<string, string>();
  for (const p of ctx.pages) if (p.htmlOk && p.canonical && p.canonical !== p.url) canonicalOf.set(p.url, p.canonical);
  const edgesBySource = new Map<string, SiteEdge[]>();
  const inbound = new Map<string, Set<string>>();
  for (const e of ctx.edges) {
    const list = edgesBySource.get(e.sourceUrlId) ?? [];
    list.push(e);
    edgesBySource.set(e.sourceUrlId, list);
    if (e.internal) {
      for (const target of new Set([e.targetUrl, canonicalOf.get(e.targetUrl) ?? e.targetUrl])) {
        const s = inbound.get(target) ?? new Set<string>();
        s.add(e.sourceUrlId);
        inbound.set(target, s);
      }
    }
  }
  for (const p of ctx.pages.filter((x) => x.scorable)) {
    const edges = edgesBySource.get(p.urlId) ?? [];
    const internal = edges.filter((e) => e.internal);
    const external = edges.filter((e) => !e.internal);
    const brokenInt = internal.filter((e) => e.targetOutcome === "broken");
    if (internal.length) {
      push(out, p.urlId, brokenInt.length
        ? { ruleId: "LNK-BROKEN-INTERNAL", status: "fail", observed: `${brokenInt.length} broken internal link(s)`, expected: "All internal links resolve", evidence: { links: brokenInt.slice(0, 25).map((e) => ({ target: e.targetUrl, status: e.targetStatus, anchor: e.anchor, navigational: e.navigational })) } }
        : { ruleId: "LNK-BROKEN-INTERNAL", status: "pass" });
      const toRedirect = internal.filter((e) => e.targetOutcome === "redirect");
      push(out, p.urlId, toRedirect.length
        ? { ruleId: "LNK-TO-REDIRECT", status: "fail", observed: `${toRedirect.length} link(s) to redirecting URLs`, expected: "Link to final URLs", evidence: { links: toRedirect.slice(0, 25).map((e) => ({ target: e.targetUrl, anchor: e.anchor })) } }
        : { ruleId: "LNK-TO-REDIRECT", status: "pass" });
    }
    const checkedExt = external.filter((e) => e.targetOutcome && e.targetOutcome !== "unchecked");
    if (checkedExt.length) {
      const brokenExt = checkedExt.filter((e) => e.targetOutcome === "broken");
      const uncertain = checkedExt.filter((e) => e.targetOutcome === "timeout");
      push(out, p.urlId, brokenExt.length
        ? { ruleId: "LNK-BROKEN-EXTERNAL", status: "fail", observed: `${brokenExt.length} broken external link(s)${uncertain.length ? `, ${uncertain.length} uncertain (timeout)` : ""}`, expected: "Outbound links resolve", evidence: { links: brokenExt.slice(0, 25).map((e) => ({ target: e.targetUrl, status: e.targetStatus, anchor: e.anchor })), uncertain: uncertain.slice(0, 10).map((e) => e.targetUrl) } }
        : { ruleId: "LNK-BROKEN-EXTERNAL", status: "pass", observed: uncertain.length ? `${uncertain.length} uncertain (timeout)` : undefined });
    }
    // Orphans: in sitemap, fetched, but no crawled page links to it.
    if (p.inSitemap && p.pageType !== "home") {
      const sources = [...(inbound.get(p.url) ?? [])].filter((s) => s !== p.urlId);
      push(out, p.urlId, sources.length === 0
        ? { ruleId: "LNK-ORPHAN", status: "fail", observed: "0 inbound internal links from crawled pages", expected: "At least one internal link", confidence: ctx.crawlComplete ? "high" : "low", evidence: { crawlComplete: ctx.crawlComplete } }
        : { ruleId: "LNK-ORPHAN", status: "pass", observed: `${sources.length} inbound link(s)` });
    }
  }

  // ---- Canonical targets ----
  for (const p of ctx.pages.filter((x) => x.htmlOk && x.canonical && x.canonical !== x.url)) {
    const target = byUrl.get(p.canonical!);
    let verdict: TargetVerdict | undefined;
    if (target) {
      verdict = {
        status: target.status,
        outcome: target.chainLength > 0 ? "redirect" : target.status && target.status >= 400 ? "broken" : target.status ? "ok" : "timeout",
        noindex: target.indexability === "noindex",
      };
    } else verdict = ctx.targets.get(p.canonical!);
    if (!verdict || verdict.outcome === "unchecked" || verdict.outcome === "timeout") continue;
    const bad = verdict.outcome !== "ok" || verdict.noindex;
    push(out, p.urlId, bad
      ? { ruleId: "IDX-CANONICAL-TARGET", status: "fail", observed: `canonical ${p.canonical} → ${verdict.outcome}${verdict.status ? ` (HTTP ${verdict.status})` : ""}${verdict.noindex ? ", noindex" : ""}`, expected: "Canonical target is 200 and indexable" }
      : { ruleId: "IDX-CANONICAL-TARGET", status: "pass" });
  }

  // ---- hreflang reciprocity (only between crawled pages) ----
  for (const p of ctx.pages.filter((x) => x.scorable && x.hreflang.length)) {
    const missing: string[] = [];
    let checked = 0;
    for (const alt of p.hreflang) {
      if (alt.href === p.url) continue;
      const other = byUrl.get(alt.href);
      if (!other || !other.scorable) continue;
      checked++;
      if (!other.hreflang.some((h) => h.href === p.url)) missing.push(alt.href);
    }
    if (checked) {
      push(out, p.urlId, missing.length
        ? { ruleId: "INTL-HREFLANG-RETURN", status: "fail", observed: `${missing.length} alternate(s) without return link`, expected: "Reciprocal hreflang", evidence: { alternates: missing.slice(0, 20) } }
        : { ruleId: "INTL-HREFLANG-RETURN", status: "pass" });
    }
  }
  return out;
}
