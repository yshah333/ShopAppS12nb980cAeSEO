import { useEffect } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { siteContext } from "../lib/route-helpers.server";
import {
  activeRun, categoryPassRates, issueCounts, issueGroups, latestRun, recentActivity, runProgress, scoreHistory, scoresForRun, indexabilityDistribution,
} from "../services/reports.server";
import { CATEGORY_LABEL } from "../crawler/rules/registry";
import { TEMPLATE_GROUP_LABEL, type TemplateGroup } from "../crawler/url";
import { Badge, Banner, Card, EmptyState, Page, ProgressBar, ScoreBar, ScoreTile, Section, SeverityBadge, StatTile, useHref } from "../ui/components";
import { DataTable, DateTime, StackBar, TrendChart } from "../ui/data";
import { StartAuditForm } from "../ui/start-audit";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { ctx, site } = await siteContext(request);
  const base = { tz: ctx.shop.timezone, mode: ctx.mode, primaryDomain: ctx.shop.primaryDomainUrl };
  if (!site) return { ...base, site: null } as const;
  const shopId = ctx.shop.id;
  const [active, last] = await Promise.all([activeRun(shopId, site.id), latestRun(shopId, site.id, { done: true, full: true })]);
  if (!last) return { ...base, site: { id: site.id, origin: site.origin }, active: active ? runProgress(active) : null, activeId: active?.id ?? null, last: null } as const;
  const [scores, history, counts, groups, passRates, activity, idx] = await Promise.all([
    scoresForRun(shopId, last.id),
    scoreHistory(shopId, site.id),
    issueCounts(shopId, site.id, last.startedAt),
    issueGroups(shopId, site.id, { since: last.startedAt }),
    categoryPassRates(shopId, last.id),
    recentActivity(shopId, 8),
    indexabilityDistribution(shopId, last.id),
  ]);
  // Only compare with the previous audit when it used the same scoring version.
  const prevCandidate = history.length >= 2 ? history[history.length - 2] : null;
  const latestVersion = history.length ? history[history.length - 1].version : null;
  const prev = prevCandidate && prevCandidate.version === latestVersion ? prevCandidate : null;
  const ai = (last.aiCrawlerAccess as { bots: { token: string; scored: boolean; allowedAll: boolean; purpose: string }[] } | null)?.bots ?? [];
  const scoredBots = ai.filter((b) => b.scored);
  const totalPages = idx.reduce((a, r) => a + r.n, 0);
  const indexable = idx.filter((r) => r.indexability === "eligible").reduce((a, r) => a + r.n, 0);
  const canonicalized = idx.filter((r) => r.indexability === "alternate_canonical").reduce((a, r) => a + r.n, 0);
  return {
    ...base,
    site: { id: site.id, origin: site.origin },
    active: active ? runProgress(active) : null,
    activeId: active?.id ?? null,
    last: { id: last.id, finishedAt: last.finishedAt?.toISOString() ?? null, fetched: last.urlsFetched, status: last.status },
    store: scores.store,
    prev,
    templates: scores.templates,
    history: history.map((h) => ({ at: h.at?.toISOString() ?? null, overall: h.overall, technical: h.technical, onPage: h.onPage, geo: h.geo })),
    counts,
    topIssues: groups.slice(0, 8).map((g) => ({ ruleId: g.ruleId, n: g.n, title: g.rule.title, severity: g.rule.severity, category: g.rule.category, autoFix: g.rule.autoFix, why: g.rule.why })),
    passRates,
    activity: activity.map((a) => ({ id: a.id, action: a.action, actor: a.actor, at: a.createdAt.toISOString(), target: a.target })),
    ai: { allowed: scoredBots.filter((b) => b.allowedAll).length, total: scoredBots.length, blocked: scoredBots.filter((b) => !b.allowedAll).map((b) => b.token) },
    indexable: { n: indexable, canonicalized, total: totalPages },
  } as const;
};

const TEMPLATE_ORDER: TemplateGroup[] = ["home", "product", "collection", "content", "other"];
const ACTIONS: Record<string, string> = {
  "crawl.started": "Audit started",
  "crawl.finished": "Audit finished",
  "crawl.recheck": "URL recheck requested",
  "crawl.cancel_requested": "Audit cancellation requested",
  "crawl.resumed": "Audit resumed",
  "issue.ignored": "Issue ignored",
  "issue.reopened": "Issue reopened",
};

function ActiveRunBanner({ p, id }: { p: NonNullable<ReturnType<typeof runProgress>>; id: string }) {
  const href = useHref();
  return (
    <Banner tone="info" title={`Audit ${p.status === "QUEUED" ? "queued" : "in progress"}${p.phase ? ` · ${p.phase.replace("_", " ")}` : ""}`} action={<Link className="btn btn--sm" to={href(`/app/audit/runs/${id}`)}>View progress</Link>}>
      <div style={{ marginTop: 6, maxWidth: 520 }}>
        <ProgressBar value={p.done} max={Math.max(p.target, 1)} label="Audit progress" />
        <div className="small muted" style={{ marginTop: 4 }}>
          {p.fetched} fetched · {p.failed} failed · {p.discovered} discovered · limit {p.limit}
        </div>
      </div>
    </Banner>
  );
}

export default function Dashboard() {
  const d = useLoaderData<typeof loader>();
  const href = useHref();
  const revalidator = useRevalidator();
  const active = d.site && "active" in d ? d.active : null;
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => revalidator.state === "idle" && revalidator.revalidate(), 3000);
    return () => clearInterval(t);
  }, [active, revalidator]);

  if (!d.site) {
    return (
      <Page title="Welcome" subtitle="Run a read-only SEO and GEO audit of your storefront. Nothing on your store is changed.">
        <Card title="Start your first audit">
          <StartAuditForm defaultUrl={d.primaryDomain ?? ""} />
        </Card>
      </Page>
    );
  }
  if (!("last" in d) || !d.last) {
    return (
      <Page title="Dashboard" subtitle={`No completed audit yet for ${d.site.origin}.`}>
        {"active" in d && d.active && d.activeId ? <ActiveRunBanner p={d.active} id={d.activeId} /> : (
          <Card title="Start your first audit">
            <StartAuditForm defaultUrl={d.site.origin} />
          </Card>
        )}
      </Page>
    );
  }
  const s = d.store;
  const src = `Audit of ${d.last.fetched} URLs`;
  const byGroup = Object.fromEntries(d.templates.map((t) => [t.group, t]));
  const categories = Object.entries(CATEGORY_LABEL).map(([key, label]) => {
    const pr = d.passRates[key];
    const c = d.counts.byCategory[key] ?? { critical: 0, warning: 0, notice: 0, total: 0 };
    return { key, label, rate: pr && pr.applicable ? Math.round(((pr.pass + pr.partial * 0.5) / pr.applicable) * 1000) / 10 : null, applicable: pr?.applicable ?? 0, ...c };
  });

  return (
    <Page
      title="Dashboard"
      subtitle={<>Store health for <span className="mono">{d.site.origin}</span> from the audit finished <DateTime value={d.last.finishedAt} tz={d.tz} />. Scores are this app&apos;s diagnostic measurements, not Google or AI-platform ranking scores.</>}
      actions={<Link className="btn btn--primary" to={href("/app/audit")}>Run new audit</Link>}
    >
      {d.active && d.activeId ? <div className="section"><ActiveRunBanner p={d.active} id={d.activeId} /></div> : null}

      <div className="grid grid--4 section">
        <ScoreTile label="Overall SEO health" score={s?.overall ?? null} previous={d.prev?.overall ?? null} source={src} to={href("/app/pages")} help="Weighted: technical 40%, on-page 35%, GEO 25%; templates weighted home 20, products 35, collections 25, pages & blog 15, other 5. See Settings › Methodology." />
        <ScoreTile label="Technical SEO" score={s?.technical ?? null} previous={d.prev?.technical ?? null} source={src} to={href("/app/audit", { category: "technical" })} help="HTTP status, redirects, indexability, canonicals, international and internal-link checks, severity-weighted over applicable checks." />
        <ScoreTile label="On-page SEO" score={s?.onPage ?? null} previous={d.prev?.onPage ?? null} source={src} to={href("/app/audit", { category: "onpage" })} help="Titles, descriptions, headings, duplicates, Open Graph, images and structured data." />
        <ScoreTile label="GEO readiness" score={s?.geo ?? null} previous={d.prev?.geo ?? null} source={src} to={href("/app/geo")} help="AI-search readiness: access 25%, indexability 20%, entity facts 25%, answer content 20%, evidence consistency 10%. A proprietary diagnostic, not an AI-platform ranking factor." />
      </div>

      <div className="grid grid--4 section">
        <StatTile label="Open critical issues" value={d.counts.bySeverity.critical ?? 0} tone={(d.counts.bySeverity.critical ?? 0) > 0 ? "critical" : "success"} meta={`${d.counts.total} open issues in total · ${d.counts.bySeverity.warning ?? 0} warnings`} />
        <StatTile label="Pages scored" value={s?.pagesScored ?? 0} meta={`${d.last.fetched} URLs fetched · redirects & errors are listed, not scored`} help="Only HTML pages that returned 200 without redirect are scored. Unaudited pages are never counted as 0." />
        <StatTile label="Indexing signals OK" help="Share of crawled URLs that are either indexable or correctly canonicalized to another URL. Crawler-inferred; not Google's index status." value={d.indexable.total ? `${Math.round(((d.indexable.n + d.indexable.canonicalized) / d.indexable.total) * 100)}%` : "—"} meta={`${d.indexable.n} indexable · ${d.indexable.canonicalized} canonicalized · ${d.indexable.total - d.indexable.n - d.indexable.canonicalized} noindex, blocked, redirect or error`} />
        <StatTile label="AI crawler access" value={d.ai.total ? `${d.ai.allowed}/${d.ai.total}` : "—"} tone={d.ai.allowed < d.ai.total ? "warning" : "success"} meta={d.ai.blocked.length ? `Blocked: ${d.ai.blocked.join(", ")}` : "All search & AI-retrieval crawlers allowed by robots.txt"} />
      </div>

      <div className="grid grid--main-side section">
        <Card title="Scores by template" sub="Mean of page scores within each template" flush>
          <DataTable
            rows={TEMPLATE_ORDER.filter((g) => byGroup[g])}
            rowKey={(g) => g}
            columns={[
              { key: "t", header: "Template", cell: (g) => <Link to={href("/app/pages", { type: g === "content" ? "content" : g === "other" ? null : g })}>{TEMPLATE_GROUP_LABEL[g]}</Link> },
              { key: "n", header: "Pages", num: true, cell: (g) => byGroup[g].pagesScored },
              { key: "o", header: "Overall", cell: (g) => <ScoreBar score={byGroup[g].overall} label="Overall" /> },
              { key: "te", header: "Technical", cell: (g) => <ScoreBar score={byGroup[g].technical} label="Technical" /> },
              { key: "op", header: "On-page", cell: (g) => <ScoreBar score={byGroup[g].onPage} label="On-page" /> },
              { key: "g", header: "GEO", cell: (g) => <ScoreBar score={byGroup[g].geo} label="GEO" /> },
            ]}
          />
        </Card>
        <Card title="Score history" sub="Store-level scores per completed audit">
          {d.history.length >= 2 ? (
            <TrendChart
              points={d.history.map((h) => ({ label: h.at ? new Date(h.at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: d.tz || "UTC" }) : "", values: { overall: h.overall, technical: h.technical, onPage: h.onPage, geo: h.geo } }))}
              series={[
                { key: "overall", label: "Overall", color: "#2563eb" },
                { key: "technical", label: "Technical", color: "#0f766e" },
                { key: "onPage", label: "On-page", color: "#7c3aed" },
                { key: "geo", label: "GEO", color: "#d97706" },
              ]}
            />
          ) : (
            <EmptyState title="Trend needs two audits">Run another audit after making changes to see how scores move.</EmptyState>
          )}
        </Card>
      </div>

      <Section title="What to fix first" hint="Open issue types, ordered by severity then affected URLs" actions={<Link to={href("/app/audit")}>All issues →</Link>}>
        <Card flush>
          <DataTable
            rows={d.topIssues}
            rowKey={(r) => r.ruleId}
            empty={<EmptyState title="No open issues">Every evaluated check passed in the latest audit.</EmptyState>}
            columns={[
              { key: "sev", header: "Severity", cell: (r) => <SeverityBadge severity={r.severity} />, width: 110 },
              { key: "t", header: "Issue", cell: (r) => <div className="url-cell"><Link className="url-cell__path" to={href(`/app/audit/rules/${r.ruleId}`)}>{r.title}</Link><span className="url-cell__title">{r.why}</span></div> },
              { key: "c", header: "Category", cell: (r) => <span className="muted">{CATEGORY_LABEL[r.category as keyof typeof CATEGORY_LABEL]}</span> },
              { key: "n", header: "Affected URLs", num: true, cell: (r) => r.n },
              { key: "f", header: "Fix", cell: (r) => (r.autoFix === "planned_m3" ? <Badge tone="neutral">Guided · auto-fix planned</Badge> : <Badge tone="neutral">Guided fix</Badge>) },
            ]}
          />
        </Card>
      </Section>

      <div className="grid grid--main-side section">
        <Card title="Health by category" sub="Pass rate over applicable checks on scored pages · open issues by severity" flush>
          <DataTable
            rows={categories}
            rowKey={(r) => r.key}
            columns={[
              { key: "c", header: "Category", cell: (r) => <Link to={href("/app/audit", { category: r.key })}>{r.label}</Link> },
              { key: "r", header: "Checks passed", cell: (r) => <ScoreBar score={r.rate} label={`${r.label} pass rate`} /> },
              { key: "a", header: "Checks", num: true, cell: (r) => r.applicable },
              { key: "i", header: "Open issues", cell: (r) => (r.total ? <div style={{ minWidth: 140 }}><StackBar label={`${r.label} issues`} parts={[{ value: r.critical, color: "#dc2626", label: "Critical" }, { value: r.warning, color: "#d97706", label: "Warning" }, { value: r.notice, color: "#0284c7", label: "Notice" }]} /><span className="small muted">{r.critical} critical · {r.warning} warning · {r.notice} notice</span></div> : <span className="muted small">None</span>) },
            ]}
          />
        </Card>
        <div className="stack">
          <Card title="Search & AI visibility" sub="Measured data sources">
            <ul className="list" style={{ margin: "-16px" }}>
              {[
                ["Organic clicks & impressions", "Google Search Console — not connected (Milestone 3)"],
                ["Organic & AI-referral revenue", "Google Analytics 4 — not connected (Milestone 3)"],
                ["Core Web Vitals (field data)", "PageSpeed Insights / CrUX — not connected (Milestone 3)"],
                ["Measured AI visibility", "AI answer sampling — not connected (Milestone 5)"],
              ].map(([k, v]) => (
                <li key={k}>
                  <div style={{ fontWeight: 500 }}>{k}</div>
                  <div className="small muted">{v}. No values are shown until a source is connected.</div>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Recent activity" flush>
            <ul className="list">
              {d.activity.length ? d.activity.map((a) => (
                <li key={a.id} className="row row--between">
                  <span>{ACTIONS[a.action] ?? a.action}</span>
                  <span className="small muted"><DateTime value={a.at} tz={d.tz} /></span>
                </li>
              )) : <li className="muted">No activity yet.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </Page>
  );
}
