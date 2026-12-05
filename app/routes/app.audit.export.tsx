/** CSV export of issues with filter metadata (10.03). Resource route. */
import type { LoaderFunctionArgs } from "react-router";
import { siteContext } from "../lib/route-helpers.server";
import { freshnessCutoff, listIssues, type IssueView } from "../services/reports.server";
import { RULE_BY_ID } from "../crawler/rules/registry";
import { toCsv } from "../lib/csv";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { ctx, site, url } = await siteContext(request);
  if (!site) return new Response("No site", { status: 404 });
  const stateParam = (url.searchParams.get("state") ?? "open").toUpperCase();
  const state = (["OPEN", "NOT_CHECKED", "RESOLVED", "IGNORED"].includes(stateParam) ? stateParam : "OPEN") as IssueView;
  const since = await freshnessCutoff(ctx.shop.id, site.id);
  const filters = { state, since, severity: url.searchParams.get("severity") || undefined, category: url.searchParams.get("category") || undefined, ruleId: url.searchParams.get("rule") || undefined };
  const rows: unknown[][] = [];
  for (let page = 1; page <= 200; page++) {
    const { rows: chunk } = await listIssues(ctx.shop.id, site.id, filters, page, 500);
    for (const i of chunk) rows.push([i.ruleId, RULE_BY_ID.get(i.ruleId)?.title ?? "", i.severity, i.category, i.url, i.pageType, i.observed, i.expected, i.confidence, i.state, i.firstSeenAt.toISOString(), i.lastSeenAt.toISOString()]);
    if (chunk.length < 500) break;
  }
  const meta = `# site=${site.origin}; filters=${JSON.stringify(filters)}; exported=${new Date().toISOString()}\r\n`;
  const csv = meta + toCsv(["rule_id", "issue", "severity", "category", "url", "page_type", "observed", "expected", "confidence", "state", "first_seen", "last_seen"], rows);
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="seo-issues.csv"`, "cache-control": "no-store" } });
};
