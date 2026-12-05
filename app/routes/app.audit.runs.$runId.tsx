import { useEffect } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { siteContext } from "../lib/route-helpers.server";
import { getRun, runIssueSummary, runProgress, runUrlStates, scoresForRun } from "../services/reports.server";
import { Banner, Card, KeyValue, Page, ProgressBar, RunStatusBadge, ScoreRing, useHref } from "../ui/components";
import { DataTable, DateTime, duration } from "../ui/data";
import { ActionButton } from "../ui/action-button";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { ctx } = await siteContext(request);
  const run = await getRun(ctx.shop.id, params.runId ?? "");
  if (!run) throw new Response("Audit not found", { status: 404 });
  const [states, issues, scores] = await Promise.all([runUrlStates(ctx.shop.id, run.id), runIssueSummary(ctx.shop.id, run.id), scoresForRun(ctx.shop.id, run.id)]);
  return {
    tz: ctx.shop.timezone,
    run: {
      id: run.id, mode: run.mode, status: run.status, phase: run.phase, error: run.error, config: run.config as Record<string, unknown>,
      createdAt: run.createdAt.toISOString(), startedAt: run.startedAt?.toISOString() ?? null, finishedAt: run.finishedAt?.toISOString() ?? null,
      rulesVersion: run.rulesVersion, scoringVersion: run.scoringVersion,
      robots: run.robotsTxt as { url: string; status: number | null; sitemaps: string[]; groups: { agents: string[]; rules: number }[]; invalidLines: unknown[] } | null,
      sitemaps: run.sitemapSummary as { sitemaps: { url: string; status: number | null; kind: string; urlCount: number; error?: string }[]; urlCount: number; truncated: boolean; outOfScope: number } | null,
      siteFacts: run.siteFacts as { theme?: { name?: string; schema_name?: string; schema_version?: string } | null; shopifyDetected?: boolean; passwordProtected?: boolean } | null,
    },
    progress: runProgress(run),
    states,
    issues,
    store: scores.store,
  };
};

const PHASES = [
  ["preflight", "robots.txt, sitemaps & AI files"],
  ["crawling", "Crawling pages"],
  ["verifying_links", "Verifying links"],
  ["finalizing", "Scoring & issues"],
] as const;

const SKIP: Record<string, string> = {
  crawl_limit: "Not crawled — URL limit reached",
  robots_disallowed: "Disallowed by robots.txt",
  private_or_transactional_route: "Cart/checkout/account (never fetched)",
  internal_search: "Internal search (never fetched)",
  faceted_or_deep_pagination: "Faceted / deep pagination",
  tag_filter_combination: "Tag filter combination",
  app_proxy_route: "App proxy route",
};

export default function RunPage() {
  const d = useLoaderData<typeof loader>();
  const href = useHref();
  const revalidator = useRevalidator();
  const live = ["QUEUED", "RUNNING", "CANCELLING"].includes(d.run.status);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => revalidator.state === "idle" && revalidator.revalidate(), 2000);
    return () => clearInterval(t);
  }, [live, revalidator]);
  const p = d.progress;
  const phaseIdx = PHASES.findIndex(([k]) => k === d.run.phase);
  const theme = d.run.siteFacts?.theme;
  return (
    <Page
      back={{ to: href("/app/audit/history"), label: "Audit history" }}
      title={<span className="row">{d.run.mode === "FULL" ? "Site audit" : "URL recheck"} <RunStatusBadge status={d.run.status} /></span>}
      subtitle={<>Started <DateTime value={d.run.startedAt ?? d.run.createdAt} tz={d.tz} /> · duration {duration(d.run.startedAt, d.run.finishedAt)} · <span className="mono small">{d.run.rulesVersion} · {d.run.scoringVersion}</span></>}
      actions={
        <>
          {live && d.run.status !== "CANCELLING" ? <ActionButton intent="cancel" fields={{ runId: d.run.id }} tone="critical" confirm="Cancel this audit? Completed pages are kept and you can resume later." success="Cancellation requested">Cancel audit</ActionButton> : null}
          {["CANCELLED", "FAILED"].includes(d.run.status) ? <ActionButton intent="resume" fields={{ runId: d.run.id }} tone="primary" success="Audit resumed">Resume</ActionButton> : null}
          {!live && d.run.mode === "FULL" ? <Link className="btn btn--primary" to={href("/app")}>View dashboard</Link> : null}
        </>
      }
    >
      {d.run.error ? <div className="section"><Banner tone="critical" title="Audit failed">{d.run.error}. You can resume it — completed pages are kept.</Banner></div> : null}
      <div className="grid grid--main-side section">
        <Card title="Progress" sub={live ? "Live — updates every 2 seconds from the worker's recorded state" : undefined}>
          <ProgressBar value={p.done} max={Math.max(p.target, 1)} label="URLs processed" />
          <div className="row row--between small" style={{ marginTop: 6 }}>
            <span>{p.done} of {p.target} URLs processed (limit {p.limit})</span>
            <span className="muted">{p.rendered} pages rendered with JavaScript</span>
          </div>
          <div className="steps" style={{ marginTop: 12 }}>
            {PHASES.map(([k, label], i) => (
              <span key={k} className={`step ${!live || i < phaseIdx ? "step--done" : i === phaseIdx ? "step--active" : ""}`}>
                {!live || i < phaseIdx ? "✓" : i === phaseIdx ? "●" : "○"} {label}
              </span>
            ))}
          </div>
          <div className="divider" />
          <div className="grid grid--4">
            {[["Fetched", p.fetched], ["Failed", p.failed], ["Skipped", p.skipped], ["Discovered", p.discovered]].map(([k, v]) => (
              <div key={k as string}><div className="small muted">{k}</div><div style={{ fontSize: 20, fontWeight: 600 }}>{v}</div></div>
            ))}
          </div>
        </Card>
        <Card title="Result">
          {d.store ? (
            <div className="row" style={{ gap: 16 }}>
              <ScoreRing score={d.store.overall} size={84} label="Overall" />
              <KeyValue items={[["Technical", d.store.technical ?? "—"], ["On-page", d.store.onPage ?? "—"], ["GEO", d.store.geo ?? "—"], ["Pages scored", d.store.pagesScored]]} />
            </div>
          ) : (
            <p className="muted">{live ? "Scores are calculated when the crawl finishes." : d.run.mode === "SINGLE_URL" ? "Rechecks update issue status for the URL; store scores come from full audits." : "No scores for this audit."}</p>
          )}
          <div className="divider" />
          <KeyValue items={[["Critical issues", d.issues.critical ?? 0], ["Warnings", d.issues.warning ?? 0], ["Notices", d.issues.notice ?? 0]]} />
        </Card>
      </div>

      <div className="grid grid--3 section">
        <Card title="robots.txt">
          {d.run.robots ? (
            <KeyValue items={[["Status", d.run.robots.status ?? "unreachable"], ["Groups", d.run.robots.groups.map((g) => g.agents.join(", ")).join(" · ") || "none"], ["Sitemaps declared", d.run.robots.sitemaps.length], ["Invalid lines", d.run.robots.invalidLines.length]]} />
          ) : <p className="muted">Pending</p>}
        </Card>
        <Card title="XML sitemaps">
          {d.run.sitemaps ? (
            <KeyValue items={[["Files read", d.run.sitemaps.sitemaps.length], ["URLs listed", d.run.sitemaps.urlCount], ["Errors", d.run.sitemaps.sitemaps.filter((s) => s.kind === "error" || s.kind === "invalid").length], ["Other origins", d.run.sitemaps.outOfScope], ["Truncated", d.run.sitemaps.truncated ? "yes (limit)" : "no"]]} />
          ) : <p className="muted">{d.run.mode === "SINGLE_URL" ? "Not read for rechecks" : "Pending"}</p>}
        </Card>
        <Card title="Storefront">
          <KeyValue items={[["Shopify detected", d.run.siteFacts?.shopifyDetected === undefined ? "—" : d.run.siteFacts?.shopifyDetected ? "yes" : "no"], ["Theme", theme ? `${theme.schema_name ?? theme.name ?? "—"} ${theme.schema_version ?? ""}` : "—"], ["Password protected", d.run.siteFacts?.passwordProtected ? "yes" : d.run.siteFacts ? "no" : "—"]]} />
        </Card>
      </div>

      <Card title="URL outcomes" sub="Why URLs were or were not crawled" flush>
        <DataTable
          rows={d.states}
          rowKey={(s) => `${s.state}-${s.reason}`}
          columns={[
            { key: "s", header: "State", cell: (s) => s.state.toLowerCase() },
            { key: "r", header: "Reason", cell: (s) => (s.reason ? SKIP[s.reason] ?? s.reason : "—") },
            { key: "n", header: "URLs", num: true, cell: (s) => s.n },
          ]}
        />
      </Card>
    </Page>
  );
}
