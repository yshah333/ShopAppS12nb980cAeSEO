import { useEffect } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { siteContext } from "../lib/route-helpers.server";
import { activeRun, freshnessCutoff, issueCounts, issueGroups, runProgress, type IssueView } from "../services/reports.server";
import { CATEGORY_LABEL } from "../crawler/rules/registry";
import { Badge, Banner, Card, EmptyState, Page, ProgressBar, SeverityBadge, Tabs, useHref } from "../ui/components";
import { DataTable, DateTime, DownloadCsvButton, FilterBar, SearchFilter, SelectFilter } from "../ui/data";
import { StartAuditForm } from "../ui/start-audit";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { ctx, site, url } = await siteContext(request);
  const state = (url.searchParams.get("state") ?? "OPEN").toUpperCase() as IssueView;
  const filters = {
    state: (["OPEN", "NOT_CHECKED", "RESOLVED", "IGNORED"].includes(state) ? state : "OPEN") as IssueView,
    severity: url.searchParams.get("severity") || undefined,
    category: url.searchParams.get("category") || undefined,
    q: url.searchParams.get("q") || undefined,
  };
  if (!site) return { site: null, tz: ctx.shop.timezone, primary: ctx.shop.primaryDomainUrl, filters } as const;
  const since = await freshnessCutoff(ctx.shop.id, site.id);
  const [active, groups, counts] = await Promise.all([activeRun(ctx.shop.id, site.id), issueGroups(ctx.shop.id, site.id, { ...filters, since }), issueCounts(ctx.shop.id, site.id, since)]);
  const groupsFiltered = filters.q ? groups.filter((g) => g.rule.title.toLowerCase().includes(filters.q!.toLowerCase()) || g.ruleId.toLowerCase().includes(filters.q!.toLowerCase())) : groups;
  return {
    site: { id: site.id, origin: site.origin },
    tz: ctx.shop.timezone,
    primary: ctx.shop.primaryDomainUrl,
    filters,
    active: active ? { id: active.id, ...runProgress(active) } : null,
    counts,
    groups: groupsFiltered.map((g) => ({ ruleId: g.ruleId, n: g.n, lastSeen: g.lastSeen ? new Date(g.lastSeen).toISOString() : null, title: g.rule.title, why: g.rule.why, severity: g.rule.severity, category: g.rule.category, autoFix: g.rule.autoFix })),
  } as const;
};

export default function AuditPage() {
  const d = useLoaderData<typeof loader>();
  const href = useHref();
  const revalidator = useRevalidator();
  const active = d.site ? d.active : null;
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => revalidator.state === "idle" && revalidator.revalidate(), 3000);
    return () => clearInterval(t);
  }, [active, revalidator]);

  if (!d.site) {
    return (
      <Page title="Technical SEO audit" subtitle="Crawl your storefront to find technical, on-page, structured-data and GEO issues with evidence.">
        <Card title="Start an audit">
          <StartAuditForm defaultUrl={d.primary ?? ""} />
        </Card>
      </Page>
    );
  }
  const state = d.filters.state;
  return (
    <Page
      title="Technical SEO audit"
      subtitle="Issue types found across your storefront. Each issue keeps its evidence, observed vs expected values and history across audits."
      actions={<DownloadCsvButton path={href("/app/audit/export", { state, severity: d.filters.severity ?? null, category: d.filters.category ?? null })} filename="seo-issues.csv" label="Export issues" />}
    >
      <div className="section">
        {d.active ? (
          <Banner tone="info" title={`Audit ${d.active.status.toLowerCase()}${d.active.phase ? ` · ${d.active.phase.replace("_", " ")}` : ""}`} action={<Link className="btn btn--sm" to={href(`/app/audit/runs/${d.active.id}`)}>Details</Link>}>
            <div style={{ marginTop: 6, maxWidth: 560 }}>
              <ProgressBar value={d.active.done} max={Math.max(d.active.target, 1)} label="Audit progress" />
              <div className="small muted" style={{ marginTop: 4 }}>{d.active.fetched} fetched · {d.active.failed} failed · {d.active.skipped} skipped · limit {d.active.limit}</div>
            </div>
          </Banner>
        ) : (
          <Card title="Run an audit" sub="Read-only. Safe for live stores.">
            <StartAuditForm defaultUrl={d.site.origin} />
          </Card>
        )}
      </div>

      <Tabs
        tabs={[
          { to: href(null, { state: null, page: null }), label: `Open (${d.counts.total})`, current: state === "OPEN" },
          { to: href(null, { state: "not_checked", page: null }), label: `Not re-checked (${d.counts.notChecked})`, current: state === "NOT_CHECKED" },
          { to: href(null, { state: "ignored", page: null }), label: "Ignored", current: state === "IGNORED" },
          { to: href(null, { state: "resolved", page: null }), label: "Resolved", current: state === "RESOLVED" },
        ]}
      />
      {state === "NOT_CHECKED" ? <div className="section"><Banner tone="info" title="Not re-checked by the latest audit">These issues were open before, but the latest audit did not evaluate them again (for example the URL is no longer crawled). They are not counted as current findings and are not marked resolved without evidence.</Banner></div> : null}
      <Card flush>
        <FilterBar hidden={{ site: d.site.id, state: state === "OPEN" ? null : state.toLowerCase() }}>
          <SearchFilter value={d.filters.q} placeholder="Search issue types" />
          <SelectFilter name="severity" label="Severity" value={d.filters.severity} options={[{ value: "critical", label: "Critical" }, { value: "warning", label: "Warning" }, { value: "notice", label: "Notice" }]} />
          <SelectFilter name="category" label="Category" value={d.filters.category} options={Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />
        </FilterBar>
        <DataTable
          rows={d.groups}
          rowKey={(r) => r.ruleId}
          caption="Issue types"
          empty={<EmptyState title={state === "OPEN" ? "No open issues match" : `No ${state.toLowerCase().replace("_", " ")} issues`}>{state === "OPEN" ? "Adjust the filters, or run a new audit." : "Issues move here when a re-scan verifies a fix, or when you ignore them."}</EmptyState>}
          columns={[
            { key: "sev", header: "Severity", width: 110, cell: (r) => <SeverityBadge severity={r.severity} /> },
            { key: "t", header: "Issue type", cell: (r) => <div className="url-cell"><Link className="url-cell__path" to={href(`/app/audit/rules/${r.ruleId}`, { state: state === "OPEN" ? null : state.toLowerCase() })}>{r.title}</Link><span className="url-cell__title">{r.why}</span></div> },
            { key: "c", header: "Category", cell: (r) => <span className="muted nowrap">{CATEGORY_LABEL[r.category as keyof typeof CATEGORY_LABEL]}</span> },
            { key: "n", header: "URLs", num: true, cell: (r) => r.n },
            { key: "s", header: "Last seen", cell: (r) => <span className="small nowrap"><DateTime value={r.lastSeen} tz={d.tz} /></span> },
            { key: "f", header: "Fix", cell: (r) => <Badge tone="neutral">{r.autoFix === "planned_m3" ? "Guided · auto-fix planned" : "Guided"}</Badge> },
          ]}
        />
      </Card>
    </Page>
  );
}
