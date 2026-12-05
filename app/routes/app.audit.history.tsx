import type { LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData } from "react-router";
import { siteContext } from "../lib/route-helpers.server";
import { listRuns } from "../services/reports.server";
import { db } from "../db.server";
import { scoreSnapshots } from "../db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { Card, EmptyState, Page, RunStatusBadge, ScoreBar, useHref } from "../ui/components";
import { DataTable, DateTime, duration } from "../ui/data";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { ctx, site } = await siteContext(request);
  if (!site) return { tz: ctx.shop.timezone, runs: [], origin: null };
  const runs = await listRuns(ctx.shop.id, site.id, 50);
  const scores = runs.length
    ? await db.select().from(scoreSnapshots).where(and(eq(scoreSnapshots.shopId, ctx.shop.id), eq(scoreSnapshots.scope, "store"), inArray(scoreSnapshots.runId, runs.map((r) => r.id))))
    : [];
  const byRun = new Map(scores.map((s) => [s.runId, s]));
  return {
    tz: ctx.shop.timezone,
    origin: site.origin,
    runs: runs.map((r) => ({ id: r.id, mode: r.mode, status: r.status, createdAt: r.createdAt.toISOString(), startedAt: r.startedAt?.toISOString() ?? null, finishedAt: r.finishedAt?.toISOString() ?? null, fetched: r.urlsFetched, failed: r.urlsFailed, overall: byRun.get(r.id)?.overall ?? null, seeds: (r.config as { seeds?: string[] }).seeds ?? [] })),
  };
};

export default function History() {
  const d = useLoaderData<typeof loader>();
  const href = useHref();
  return (
    <Page title="Audit history" subtitle={d.origin ? <>All audits and rechecks for <span className="mono">{d.origin}</span>, newest first.</> : "No audits yet."}>
      <Card flush>
        <DataTable
          rows={d.runs}
          rowKey={(r) => r.id}
          caption="Audit history"
          empty={<EmptyState title="No audits yet" actions={<Link className="btn btn--primary" to={href("/app/audit")}>Start an audit</Link>} />}
          columns={[
            { key: "d", header: "Started", cell: (r) => <Link to={href(`/app/audit/runs/${r.id}`)}><DateTime value={r.startedAt ?? r.createdAt} tz={d.tz} /></Link> },
            { key: "m", header: "Type", cell: (r) => (r.mode === "FULL" ? "Site audit" : <span title={r.seeds.join(", ")}>URL recheck</span>) },
            { key: "s", header: "Status", cell: (r) => <RunStatusBadge status={r.status} /> },
            { key: "u", header: "URLs fetched", num: true, cell: (r) => r.fetched },
            { key: "f", header: "Failed", num: true, cell: (r) => r.failed },
            { key: "t", header: "Duration", cell: (r) => duration(r.startedAt, r.finishedAt) },
            { key: "o", header: "Overall score", cell: (r) => (r.mode === "FULL" ? <ScoreBar score={r.overall} label="Overall" /> : <span className="muted small">n/a</span>) },
          ]}
        />
      </Card>
    </Page>
  );
}
