import type { LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData } from "react-router";
import { intParam, siteContext } from "../lib/route-helpers.server";
import { latestRun, listPages, pageTypeCounts } from "../services/reports.server";
import { PAGE_TYPE_LABEL, type PageType } from "../crawler/url";
import { Card, EmptyState, IndexabilityBadge, INDEXABILITY_LABEL, Page, ScoreBar, Tabs, useHref } from "../ui/components";
import { DataTable, DateTime, FilterBar, Pagination, SearchFilter, SelectFilter, UrlCell } from "../ui/data";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { ctx, site, url } = await siteContext(request);
  const f = {
    type: url.searchParams.get("type") || undefined,
    q: url.searchParams.get("q") || undefined,
    sort: url.searchParams.get("sort") || "overall",
    dir: (url.searchParams.get("dir") === "desc" ? "desc" : "asc") as "asc" | "desc",
    indexability: url.searchParams.get("indexability") || undefined,
  };
  if (!site) return { site: null, f, tz: ctx.shop.timezone } as const;
  const run = await latestRun(ctx.shop.id, site.id, { done: true, full: true });
  if (!run) return { site: { id: site.id }, run: null, f, tz: ctx.shop.timezone } as const;
  const [list, types] = await Promise.all([listPages(ctx.shop.id, run.id, f, intParam(url, "page", 1)), pageTypeCounts(ctx.shop.id, run.id)]);
  return { site: { id: site.id }, run: { id: run.id, finishedAt: run.finishedAt?.toISOString() ?? null }, f, list, types, tz: ctx.shop.timezone } as const;
};

export default function Pages() {
  const d = useLoaderData<typeof loader>();
  const href = useHref();
  if (!d.site || !("run" in d) || !d.run) {
    return (
      <Page title="Pages & scores" subtitle="Per-page SEO, technical, on-page and GEO scores.">
        <Card><EmptyState title="No completed audit yet" actions={<Link className="btn btn--primary" to={href("/app/audit")}>Run an audit</Link>}>Scores appear here after the first audit finishes.</EmptyState></Card>
      </Page>
    );
  }
  const count = (types: string[]) => d.types.filter((t) => types.includes(t.pageType)).reduce((a, t) => a + t.n, 0);
  const tab = (type: string | null, label: string, types: string[]) => ({ to: href(null, { type, page: null }), label: `${label} (${type ? count(types) : d.types.reduce((a, t) => a + t.n, 0)})`, current: (d.f.type ?? null) === type });
  return (
    <Page title="Pages & scores" subtitle={<>Every URL from the audit finished <DateTime value={d.run.finishedAt} tz={d.tz} />. Redirects, errors and blocked URLs are listed but not scored.</>}>
      <Tabs tabs={[tab(null, "All", []), tab("home", "Homepage", ["home"]), tab("product", "Products", ["product"]), tab("collection", "Collections", ["collection", "collection_list"]), tab("content", "Pages & blog", ["page", "article", "blog"]), tab("policy", "Policies", ["policy"])]} />
      <Card flush>
        <FilterBar hidden={{ site: d.site.id, type: d.f.type, sort: d.f.sort, dir: d.f.dir }}>
          <SearchFilter value={d.f.q} placeholder="URL or title" />
          <SelectFilter name="indexability" label="Indexability" value={d.f.indexability} options={Object.entries(INDEXABILITY_LABEL).map(([value, label]) => ({ value, label }))} />
        </FilterBar>
        <DataTable
          rows={d.list.rows}
          rowKey={(r) => r.id}
          sort={d.f.sort}
          dir={d.f.dir}
          caption="Pages"
          empty={<EmptyState title="No pages match these filters" />}
          columns={[
            { key: "url", header: "Page", sortable: true, cell: (r) => <UrlCell url={r.url} title={r.title ?? PAGE_TYPE_LABEL[r.pageType as PageType]} to={href(`/app/pages/${r.id}`)} /> },
            { key: "type", header: "Type", cell: (r) => <span className="muted nowrap">{PAGE_TYPE_LABEL[r.pageType as PageType]}</span> },
            { key: "status", header: "HTTP", sortable: true, num: true, cell: (r) => r.status ?? "—" },
            { key: "idx", header: "Indexability", cell: (r) => <IndexabilityBadge value={r.indexability} /> },
            { key: "overall", header: "Overall", sortable: true, cell: (r) => <ScoreBar score={r.overall} label="Overall" /> },
            { key: "technical", header: "Technical", sortable: true, cell: (r) => <ScoreBar score={r.technical} label="Technical" /> },
            { key: "onpage", header: "On-page", sortable: true, cell: (r) => <ScoreBar score={r.onPage} label="On-page" /> },
            { key: "geo", header: "GEO", sortable: true, cell: (r) => <ScoreBar score={r.geo} label="GEO" /> },
            { key: "f", header: "Failing checks", num: true, cell: (r) => r.failing },
          ]}
        />
        <Pagination page={d.list.page} pageSize={d.list.pageSize} total={d.list.total} />
      </Card>
    </Page>
  );
}
