import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { intParam, siteContext } from "../lib/route-helpers.server";
import { freshnessCutoff, listIssues, type IssueView } from "../services/reports.server";
import { CATEGORY_LABEL, RULE_BY_ID } from "../crawler/rules/registry";
import { PAGE_TYPE_LABEL, type PageType } from "../crawler/url";
import { Badge, Card, EmptyState, Page, SeverityBadge, Tabs, useHref } from "../ui/components";
import { DataTable, DateTime, DownloadCsvButton, FilterBar, Pagination, SearchFilter, SelectFilter, UrlCell } from "../ui/data";
import { ActionButton } from "../ui/action-button";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { ctx, site, url } = await siteContext(request);
  const rule = RULE_BY_ID.get(params.ruleId ?? "");
  if (!rule) throw new Response("Unknown issue type", { status: 404 });
  const stateParam = (url.searchParams.get("state") ?? "open").toUpperCase();
  const state = (["OPEN", "NOT_CHECKED", "RESOLVED", "IGNORED"].includes(stateParam) ? stateParam : "OPEN") as IssueView;
  const page = intParam(url, "page", 1);
  const q = url.searchParams.get("q") || undefined;
  const pageType = url.searchParams.get("type") || undefined;
  const since = site ? await freshnessCutoff(ctx.shop.id, site.id) : null;
  const list = site ? await listIssues(ctx.shop.id, site.id, { ruleId: rule.id, state, q, pageType, since }, page) : { rows: [], total: 0, page, pageSize: 50 };
  return {
    tz: ctx.shop.timezone,
    siteId: site?.id ?? null,
    rule,
    state,
    q,
    pageType,
    list: { ...list, rows: list.rows.map((i) => ({ id: i.id, url: i.url, pageType: i.pageType, observed: i.observed, expected: i.expected, confidence: i.confidence, firstSeenAt: i.firstSeenAt.toISOString(), lastSeenAt: i.lastSeenAt.toISOString(), state: i.state })) },
  };
};

export default function RulePage() {
  const d = useLoaderData<typeof loader>();
  const href = useHref();
  const r = d.rule;
  return (
    <Page
      back={{ to: href("/app/audit"), label: "Technical SEO audit" }}
      title={r.title}
      subtitle={<span className="row"><SeverityBadge severity={r.severity} /><Badge>{CATEGORY_LABEL[r.category]}</Badge><span className="mono muted small">{r.id} · v{r.version}</span></span>}
      actions={<DownloadCsvButton path={href("/app/audit/export", { rule: r.id, state: d.state.toLowerCase() })} filename={`${r.id}.csv`} label="Export URLs" />}
    >
      <div className="grid grid--2 section">
        <Card title="Why it matters"><p>{r.why}</p></Card>
        <Card title="How to fix" footer={<span>{r.autoFix === "planned_m3" ? "Automatic fix planned for a later milestone (preview → approval → backup → verify)." : "Guided fix — this app does not change your store in audit-only mode."}</span>}><p>{r.fix}</p></Card>
      </div>
      <Tabs
        tabs={[
          { to: href(null, { state: null, page: null }), label: "Open", current: d.state === "OPEN" },
          { to: href(null, { state: "not_checked", page: null }), label: "Not re-checked", current: d.state === "NOT_CHECKED" },
          { to: href(null, { state: "ignored", page: null }), label: "Ignored", current: d.state === "IGNORED" },
          { to: href(null, { state: "resolved", page: null }), label: "Resolved", current: d.state === "RESOLVED" },
        ]}
      />
      <Card flush>
        <FilterBar hidden={{ site: d.siteId, state: d.state === "OPEN" ? null : d.state.toLowerCase() }}>
          <SearchFilter value={d.q} placeholder="Filter by URL" />
          <SelectFilter name="type" label="Page type" value={d.pageType} options={["home", "product", "collection", "collection_list", "collection_tag", "page", "article", "blog", "policy", "other"].map((v) => ({ value: v, label: PAGE_TYPE_LABEL[v as PageType] }))} />
        </FilterBar>
        <DataTable
          rows={d.list.rows}
          rowKey={(i) => i.id}
          caption="Affected URLs"
          empty={<EmptyState title="No URLs in this view" />}
          columns={[
            { key: "u", header: "URL", cell: (i) => <UrlCell url={i.url} title={PAGE_TYPE_LABEL[i.pageType as PageType]} to={href(`/app/audit/issues/${i.id}`)} /> },
            { key: "o", header: "Observed", cell: (i) => <span className="small" style={{ display: "block", maxWidth: 380 }}>{i.observed ?? "—"}</span> },
            { key: "e", header: "Expected", cell: (i) => <span className="small muted">{i.expected ?? "—"}</span> },
            { key: "c", header: "Confidence", cell: (i) => <Badge tone={i.confidence === "high" ? "neutral" : "warning"}>{i.confidence}</Badge> },
            { key: "s", header: "Last seen", cell: (i) => <span className="small nowrap"><DateTime value={i.lastSeenAt} tz={d.tz} /></span> },
            { key: "a", header: <span className="sr-only">Actions</span>, cell: (i) => (
              <span className="row nowrap">
                <ActionButton intent="recheck" fields={{ url: i.url }} size="sm" success="Recheck queued">Recheck</ActionButton>
                {i.state === "IGNORED" ? <ActionButton intent="reopen" fields={{ issueId: i.id }} size="sm" success="Issue reopened">Reopen</ActionButton> : i.state === "OPEN" ? <ActionButton intent="ignore" fields={{ issueId: i.id }} size="sm" success="Issue ignored">Ignore</ActionButton> : null}
              </span>
            ) },
          ]}
        />
        <Pagination page={d.list.page} pageSize={d.list.pageSize} total={d.list.total} />
      </Card>
    </Page>
  );
}
