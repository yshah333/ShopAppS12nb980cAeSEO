import type { LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData } from "react-router";
import { siteContext } from "../lib/route-helpers.server";
import { getIssue, latestSnapshotForUrl } from "../services/reports.server";
import { CATEGORY_LABEL, RULE_BY_ID } from "../crawler/rules/registry";
import { PAGE_TYPE_LABEL, type PageType } from "../crawler/url";
import { Badge, Card, ExternalLink, KeyValue, Page, SeverityBadge, useHref } from "../ui/components";
import { DateTime } from "../ui/data";
import { ActionButton } from "../ui/action-button";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { ctx } = await siteContext(request);
  const issue = await getIssue(ctx.shop.id, params.issueId ?? "");
  if (!issue) throw new Response("Issue not found", { status: 404 });
  const rule = RULE_BY_ID.get(issue.ruleId)!;
  const snapshotId = await latestSnapshotForUrl(ctx.shop.id, issue.siteId, issue.url);
  return { tz: ctx.shop.timezone, issue: { ...issue, firstSeenAt: issue.firstSeenAt.toISOString(), lastSeenAt: issue.lastSeenAt.toISOString(), lastCheckedAt: issue.lastCheckedAt.toISOString(), resolvedAt: issue.resolvedAt?.toISOString() ?? null }, rule, snapshotId };
};

const STATE_TONE = { OPEN: "warning", RESOLVED: "success", IGNORED: "neutral" } as const;

export default function IssuePage() {
  const { issue: i, rule, snapshotId, tz } = useLoaderData<typeof loader>();
  const href = useHref();
  return (
    <Page
      back={{ to: href(`/app/audit/rules/${rule.id}`), label: rule.title }}
      title={rule.title}
      subtitle={<span className="mono">{i.url}</span>}
      actions={
        <>
          <ActionButton intent="recheck" fields={{ url: i.url }} success="Recheck queued — status updates after verification">Recheck URL</ActionButton>
          {i.state === "IGNORED" ? <ActionButton intent="reopen" fields={{ issueId: i.id }} success="Issue reopened">Reopen</ActionButton> : i.state === "OPEN" ? <ActionButton intent="ignore" fields={{ issueId: i.id }} success="Issue ignored" confirm="Ignore this issue? It will stay hidden from open issues on future audits until you reopen it.">Ignore</ActionButton> : null}
        </>
      }
    >
      <div className="grid grid--main-side section">
        <div className="stack">
          <Card title="Evidence">
            <KeyValue
              items={[
                ["Observed", <span key="o">{i.observed ?? "—"}</span>],
                ["Expected", i.expected],
                ["Element", i.element],
              ]}
            />
            {i.evidence && Object.keys(i.evidence as object).length ? (
              <>
                <div className="divider" />
                <div className="small muted" style={{ marginBottom: 6 }}>Raw evidence (bounded)</div>
                <pre className="code">{JSON.stringify(i.evidence, null, 2)}</pre>
              </>
            ) : null}
          </Card>
          <Card title="How to fix"><p>{rule.fix}</p></Card>
        </div>
        <Card title="Status">
          <KeyValue
            items={[
              ["State", <Badge key="s" tone={STATE_TONE[i.state]}>{i.state.toLowerCase()}</Badge>],
              ["Severity", <SeverityBadge key="v" severity={i.severity} />],
              ["Category", CATEGORY_LABEL[rule.category]],
              ["Page type", PAGE_TYPE_LABEL[i.pageType as PageType]],
              ["Confidence", i.confidence],
              ["First seen", <DateTime key="f" value={i.firstSeenAt} tz={tz} />],
              ["Last seen", <DateTime key="l" value={i.lastSeenAt} tz={tz} />],
              ["Last checked", <DateTime key="c" value={i.lastCheckedAt} tz={tz} />],
              ["Resolved", i.resolvedAt ? <DateTime key="r" value={i.resolvedAt} tz={tz} /> : "—"],
              ["Rule", <span key="ru" className="mono">{rule.id} v{i.ruleVersion}</span>],
            ]}
          />
          <div className="divider" />
          <div className="stack small">
            {snapshotId ? <Link to={href(`/app/pages/${snapshotId}`)}>Open page report →</Link> : null}
            <ExternalLink href={i.url}>Open URL</ExternalLink>
            <span className="muted">An issue is marked resolved only when a later audit re-checks this URL and the check passes.</span>
          </div>
        </Card>
      </div>
    </Page>
  );
}
