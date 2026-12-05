import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { siteContext } from "../lib/route-helpers.server";
import { getPage } from "../services/reports.server";
import { CATEGORY_LABEL, RULE_BY_ID } from "../crawler/rules/registry";
import type { CheckResult } from "../crawler/rules/page-rules";
import type { PageScore } from "../crawler/scoring";
import { Badge, Banner, Card, ExternalLink, IndexabilityBadge, KeyValue, Page, ScoreBar, ScoreRing, SeverityBadge, Tabs, useHref } from "../ui/components";
import { DataTable, DateTime } from "../ui/data";
import { ActionButton } from "../ui/action-button";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { ctx, url } = await siteContext(request);
  const row = await getPage(ctx.shop.id, params.snapshotId ?? "");
  if (!row) throw new Response("Page not found", { status: 404 });
  const s = row.snap;
  const view = url.searchParams.get("view") ?? "checks";
  return {
    tz: ctx.shop.timezone,
    view,
    page: {
      id: s.id, url: s.normalizedUrl, pageType: s.pageType, status: s.statusCode, finalUrl: s.finalUrl, indexability: s.indexability,
      title: s.title, description: s.metaDescription, canonical: s.canonical, h1: s.h1, wordCount: s.wordCount, timingMs: s.timingMs, bytes: s.bytes,
      fetchedAt: s.fetchedAt.toISOString(), inSitemap: row.url.inSitemap, depth: row.url.depth, source: row.url.source,
      checks: ((s.checks as CheckResult[] | null) ?? []).filter((c) => RULE_BY_ID.has(c.ruleId)),
      score: s.scoreDetail as (Pick<PageScore, "technical" | "onpage" | "geo" | "counts"> & { version: string }) | null,
      overall: s.scoreOverall,
      extraction: s.extraction as Record<string, unknown> | null,
      rendered: s.rendered as { wordCount: number; title: string | null } | null,
      chain: (s.redirectChain as { url: string; status: number }[] | null) ?? [],
      headers: s.headers as Record<string, string> | null,
    },
  };
};

const STATUS_BADGE: Record<string, { tone: "success" | "critical" | "warning" | "neutral"; label: string }> = {
  pass: { tone: "success", label: "Pass" },
  fail: { tone: "critical", label: "Fail" },
  partial: { tone: "warning", label: "Partial" },
  na: { tone: "neutral", label: "N/A" },
};

export default function PageReport() {
  const { page: p, tz, view } = useLoaderData<typeof loader>();
  const href = useHref();
  const x = p.extraction as null | { headings?: { level: number; text: string }[]; social?: Record<string, string>; jsonLd?: { types: string[]; raw: string[]; parseErrors: unknown[] }; hreflang?: { hreflang: string; href: string }[]; images?: { src: string; alt: string | null }[]; imageCount?: number; linkSummary?: { unique: number; total: number; internalContextual: number }; lang?: string | null };
  const checks = [...p.checks].sort((a, b) => {
    const order = { fail: 0, partial: 1, pass: 2, na: 3 } as Record<string, number>;
    return order[a.status] - order[b.status];
  });
  const failing = checks.filter((c) => c.status === "fail" || c.status === "partial");
  return (
    <Page
      back={{ to: href("/app/pages"), label: "Pages & scores" }}
      title={p.title || p.url}
      subtitle={<span className="mono">{p.url}</span>}
      actions={<><ExternalLink href={p.url}>Open page</ExternalLink><ActionButton intent="recheck" fields={{ url: p.url }} success="Recheck queued">Recheck URL</ActionButton></>}
    >
      {p.overall === null ? <div className="section"><Banner tone="info" title="Not scored">This URL is listed for evidence but not scored ({p.chain.length ? "it redirects" : p.status ? `HTTP ${p.status}` : "it was not fetched"}). Unaudited URLs are never counted as 0.</Banner></div> : null}
      <div className="grid grid--4 section">
        {[
          ["Overall", p.overall],
          ["Technical", p.score?.technical.score ?? null],
          ["On-page", p.score?.onpage.score ?? null],
          ["GEO readiness", p.score?.geo.score ?? null],
        ].map(([label, score]) => (
          <div className="card" key={label as string}>
            <div className="kpi">
              <ScoreRing score={score as number | null} label={label as string} />
              <div className="kpi__body">
                <div className="kpi__label">{label}</div>
                <div className="kpi__meta">
                  {label === "Technical" && p.score ? `${p.score.technical.checks} checks · ${p.score.technical.earned.toFixed(1)}/${p.score.technical.possible} weight` : null}
                  {label === "On-page" && p.score ? `${p.score.onpage.checks} checks · ${p.score.onpage.earned.toFixed(1)}/${p.score.onpage.possible} weight` : null}
                  {label === "GEO readiness" && p.score ? `${p.score.geo.dimensionsMeasured} of 5 dimensions measured` : null}
                  {label === "Overall" ? `${failing.length} failing · ${checks.filter((c) => c.status === "pass").length} passing` : null}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <Tabs tabs={[
        { to: href(null, { view: null }), label: `Checks (${checks.filter((c) => c.status !== "na").length})`, current: view === "checks" },
        { to: href(null, { view: "metadata" }), label: "Metadata & headings", current: view === "metadata" },
        { to: href(null, { view: "schema" }), label: "Structured data", current: view === "schema" },
        { to: href(null, { view: "response" }), label: "Response", current: view === "response" },
      ]} />

      {view === "checks" ? (
        <div className="grid grid--main-side">
          <Card flush>
            <DataTable
              rows={checks.filter((c) => c.status !== "na")}
              rowKey={(c) => `${c.ruleId}-${c.element ?? ""}`}
              caption="Checks"
              columns={[
                { key: "s", header: "Result", width: 90, cell: (c) => <Badge tone={STATUS_BADGE[c.status].tone}>{STATUS_BADGE[c.status].label}{c.status === "partial" && c.score !== undefined ? ` ${Math.round(c.score * 100)}%` : ""}</Badge> },
                { key: "r", header: "Check", cell: (c) => { const r = RULE_BY_ID.get(c.ruleId)!; return <div className="url-cell"><span className="url-cell__path" style={{ whiteSpace: "normal" }}>{r.title}</span><span className="url-cell__title">{CATEGORY_LABEL[r.category]} · <SeverityBadge severity={r.severity} /></span></div>; } },
                { key: "o", header: "Observed", cell: (c) => <span className="small" style={{ display: "block", maxWidth: 360, overflowWrap: "anywhere" }}>{c.observed ?? "—"}</span> },
                { key: "e", header: "Expected", cell: (c) => <span className="small muted">{c.expected ?? "—"}</span> },
              ]}
            />
          </Card>
          <Card title="GEO readiness breakdown" sub="Dimension scores (weight)">
            {p.score ? (
              <div className="stack">
                {([["access", "Crawler access", 25], ["indexability", "Indexability", 20], ["entity", "Entity facts", 25], ["answer", "Answer content", 20], ["evidence", "Evidence consistency", 10]] as const).map(([k, label, w]) => (
                  <div key={k}>
                    <div className="row row--between small"><span>{label} <span className="muted">({w}%)</span></span>{p.score!.geo.dimensions[k].score === null ? <span className="muted">not measured</span> : null}</div>
                    <ScoreBar score={p.score!.geo.dimensions[k].score} label={label} />
                  </div>
                ))}
                <p className="small muted">Proprietary diagnostic. Not an AI-platform ranking factor; dimensions without applicable checks are excluded.</p>
              </div>
            ) : <p className="muted">Not scored.</p>}
          </Card>
        </div>
      ) : null}

      {view === "metadata" ? (
        <div className="grid grid--2">
          <Card title="Search metadata">
            <KeyValue items={[["Title", p.title], ["Title length", p.title ? `${p.title.length} characters` : "—"], ["Meta description", p.description], ["Description length", p.description ? `${p.description.length} characters` : "—"], ["Canonical", p.canonical], ["H1", p.h1], ["Language", x?.lang ?? "—"], ["Indexability", <IndexabilityBadge key="i" value={p.indexability} />], ["In sitemap", p.inSitemap ? "yes" : "no"]]} />
          </Card>
          <Card title="Heading outline" flush>
            <ul className="list">
              {(x?.headings ?? []).slice(0, 60).map((h, i) => (
                <li key={i} style={{ paddingLeft: 16 + (h.level - 1) * 14 }}><span className="mono muted">H{h.level}</span> {h.text || <span className="muted">(empty)</span>}</li>
              ))}
              {!x?.headings?.length ? <li className="muted">No headings found.</li> : null}
            </ul>
          </Card>
          <Card title="Social preview tags">
            <KeyValue items={Object.entries(x?.social ?? {}).slice(0, 14).map(([k, v]) => [<span key={k} className="mono small">{k}</span>, v])} />
          </Card>
          <Card title="Content & links">
            <KeyValue items={[["Main-content words (raw HTML)", p.wordCount ?? "—"], ["Words after JavaScript", p.rendered ? p.rendered.wordCount : "not rendered"], ["Images", x?.imageCount ?? "—"], ["Images missing alt", (x?.images ?? []).filter((i) => i.alt === null).length], ["Links (unique)", x?.linkSummary?.unique ?? "—"], ["Contextual links", x?.linkSummary?.internalContextual ?? "—"], ["hreflang alternates", x?.hreflang?.length ?? 0]]} />
          </Card>
        </div>
      ) : null}

      {view === "schema" ? (
        <Card title="JSON-LD found on this page" sub={`${x?.jsonLd?.types.join(", ") || "No types"} · Schema.org validity is not the same as Google rich-result eligibility`}>
          {(x?.jsonLd?.raw ?? []).length ? (x!.jsonLd!.raw).map((r, i) => {
            let pretty = r;
            try { pretty = JSON.stringify(JSON.parse(r), null, 2); } catch { /* show raw (invalid) */ }
            return <pre className="code" key={i} style={{ marginBottom: 12 }}>{pretty}</pre>;
          }) : <p className="muted">No JSON-LD blocks.</p>}
        </Card>
      ) : null}

      {view === "response" ? (
        <div className="grid grid--2">
          <Card title="HTTP">
            <KeyValue items={[["Status", p.status ?? "—"], ["Final URL", p.finalUrl], ["Time to first byte", p.timingMs !== null ? `${p.timingMs} ms (crawler sample)` : "—"], ["Size", p.bytes ? `${(p.bytes / 1024).toFixed(1)} KB` : "—"], ["Crawl depth", p.depth], ["Discovered via", p.source], ["Fetched", <DateTime key="f" value={p.fetchedAt} tz={tz} />]]} />
            {p.chain.length ? <><div className="divider" /><div className="small muted">Redirect chain</div><ol className="small">{p.chain.map((h, i) => <li key={i}><span className="mono">{h.status}</span> {h.url}</li>)}<li>{p.finalUrl}</li></ol></> : null}
          </Card>
          <Card title="Response headers (subset)">
            <KeyValue items={Object.entries(p.headers ?? {}).map(([k, v]) => [<span key={k} className="mono small">{k}</span>, <span key={`${k}v`} className="small">{v}</span>])} />
          </Card>
        </div>
      ) : null}
    </Page>
  );
}
