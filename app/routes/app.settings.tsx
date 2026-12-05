import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { requireShop } from "../lib/shop-context.server";
import { listSites, recentJobs } from "../services/reports.server";
import { systemStatus } from "../services/status.server";
import { GEO_DIMENSION_WEIGHT, GROUP_WEIGHT, SCORING_VERSION, SEVERITY_WEIGHT, TEMPLATE_WEIGHT } from "../crawler/scoring";
import { RULES, RULES_VERSION, CATEGORY_LABEL } from "../crawler/rules/registry";
import { Badge, Banner, Card, KeyValue, Page, Section, SeverityBadge, Tabs, useHref } from "../ui/components";
import { DataTable, DateTime } from "../ui/data";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await requireShop(request);
  const view = new URL(request.url).searchParams.get("view") ?? "status";
  const [status, sites, jobs] = await Promise.all([
    systemStatus({ mode: ctx.mode, scopes: ctx.shop.grantedScopes, capabilities: ctx.shop.capabilities }),
    listSites(ctx.shop.id),
    recentJobs(ctx.shop.id, 15),
  ]);
  return {
    view,
    mode: ctx.mode,
    tz: ctx.shop.timezone,
    shop: { domain: ctx.shop.domain, name: ctx.shop.name, operatingMode: ctx.shop.operatingMode, planName: ctx.shop.planName, timezone: ctx.shop.timezone, currency: ctx.shop.currencyCode, capabilitiesAt: ctx.shop.capabilitiesAt?.toISOString() ?? null, capabilities: ctx.shop.capabilities as Record<string, { available: boolean; reason?: string }> | null },
    status,
    sites: sites.map((s) => ({ id: s.id, origin: s.origin, verification: s.verification, themeName: s.themeName, isPrimary: s.isPrimary })),
    jobs: jobs.map((j) => ({ id: j.id, type: j.type, status: j.status, processed: j.processed, failed: j.failed, total: j.total, createdAt: j.createdAt.toISOString(), error: j.error })),
  };
};

const STATE_TONE = { ok: "success", degraded: "warning", down: "critical", not_configured: "neutral" } as const;
const STATE_LABEL = { ok: "Operational", degraded: "Degraded", down: "Unavailable", not_configured: "Not configured" } as const;
const VERIF = { SHOPIFY_DOMAIN: ["success", "Verified (Shopify domain)"], UNVERIFIED_PUBLIC: ["warning", "Unverified public URL"], DEV_FIXTURE: ["neutral", "Test fixture"] } as const;

export default function Settings() {
  const d = useLoaderData<typeof loader>();
  const href = useHref();
  return (
    <Page title="Settings & status" subtitle="Operating mode, connected sites, live dependency health and the exact scoring methodology.">
      <Tabs tabs={[
        { to: href(null, { view: null }), label: "System status", current: d.view === "status" },
        { to: href(null, { view: "store" }), label: "Store & safety", current: d.view === "store" },
        { to: href(null, { view: "methodology" }), label: "Scoring methodology", current: d.view === "methodology" },
      ]} />

      {d.view === "status" ? (
        <>
          <Section title="Dependencies" hint="Measured live on page load">
            <Card flush>
              <DataTable rows={d.status.checks} rowKey={(c) => c.name} columns={[
                { key: "n", header: "Component", cell: (c) => <strong>{c.name}</strong> },
                { key: "s", header: "State", cell: (c) => <Badge tone={STATE_TONE[c.state]} icon={c.state === "ok" ? "success" : c.state === "down" ? "critical" : c.state === "degraded" ? "warning" : "neutral"}>{STATE_LABEL[c.state]}</Badge> },
                { key: "d", header: "Detail", cell: (c) => <span className="small">{c.detail}</span> },
                { key: "m", header: "Latency", num: true, cell: (c) => (c.ms !== undefined ? `${c.ms} ms` : "—") },
              ]} />
            </Card>
          </Section>
          <div className="grid grid--2 section">
            <Card title="Queue">
              {d.status.queueCounts ? <KeyValue items={Object.entries(d.status.queueCounts).map(([k, v]) => [k, v])} /> : <p className="muted">Queue unavailable</p>}
            </Card>
            <Card title="Shopify API">
              <KeyValue items={[["API version", <span key="v" className="mono">{d.status.apiVersion}</span>], ["Verified against docs", d.status.apiVersionVerifiedAt], ["Integration", d.mode === "embedded" ? "Embedded app (session tokens)" : "Development standalone"]]} />
            </Card>
          </div>
          <Section title="Recent jobs">
            <Card flush>
              <DataTable rows={d.jobs} rowKey={(j) => j.id} empty={<p className="muted" style={{ padding: 16 }}>No jobs yet.</p>} columns={[
                { key: "c", header: "Created", cell: (j) => <DateTime value={j.createdAt} tz={d.tz} /> },
                { key: "t", header: "Type", cell: (j) => j.type },
                { key: "s", header: "Status", cell: (j) => <Badge tone={j.status === "COMPLETED" ? "success" : j.status === "FAILED" ? "critical" : j.status === "RUNNING" ? "primary" : "neutral"}>{j.status.toLowerCase()}</Badge> },
                { key: "p", header: "Processed", num: true, cell: (j) => `${j.processed}${j.total ? ` / ${j.total}` : ""}` },
                { key: "f", header: "Failed", num: true, cell: (j) => j.failed },
                { key: "e", header: "Error", cell: (j) => <span className="small">{j.error ?? "—"}</span> },
              ]} />
            </Card>
          </Section>
        </>
      ) : null}

      {d.view === "store" ? (
        <>
          <div className="section">
            <Banner tone="success" title="Audit-only mode is active and enforced on the server">
              The app cannot change products, collections, metadata, themes, redirects, robots.txt or images. Every Shopify mutation is rejected by the backend write guard in this mode — not just hidden in the interface. Preview-and-approval and authorised live optimization modes arrive with the editing features (Milestone 3), and will require approval, backup, change history and verification.
            </Banner>
          </div>
          <div className="grid grid--2 section">
            <Card title="Store">
              <KeyValue items={[["Store", d.shop.name ?? d.shop.domain], ["Domain", <span key="d" className="mono">{d.shop.domain}</span>], ["Plan", d.shop.planName], ["Timezone", d.shop.timezone ?? "UTC (not reported)"], ["Currency", d.shop.currency], ["Operating mode", <Badge key="m" tone="success">Audit only</Badge>], ["Capabilities checked", <DateTime key="c" value={d.shop.capabilitiesAt} tz={d.tz} />]]} />
            </Card>
            <Card title="Capability detection" sub="Each capability is probed separately; missing scopes disable only the affected feature">
              {d.shop.capabilities ? (
                <KeyValue items={Object.entries(d.shop.capabilities).filter(([, v]) => v && typeof v === "object" && "available" in v).map(([k, v]) => [k, v.available ? <Badge key={k} tone="success">Available</Badge> : <span key={k}><Badge tone="warning">Unavailable</Badge> <span className="small muted">{v.reason}</span></span>])} />
              ) : <p className="muted">{d.mode === "standalone" ? "Not connected to Shopify in standalone mode." : "Not probed yet."}</p>}
            </Card>
          </div>
          <Section title="Sites">
            <Card flush>
              <DataTable rows={d.sites} rowKey={(s) => s.id} empty={<p className="muted" style={{ padding: 16 }}>No sites yet. Start an audit to add one.</p>} columns={[
                { key: "o", header: "Origin", cell: (s) => <a href={href(null, { site: s.id, view: "store" })} className="mono">{s.origin}</a> },
                { key: "v", header: "Verification", cell: (s) => <Badge tone={VERIF[s.verification][0]}>{VERIF[s.verification][1]}</Badge> },
                { key: "p", header: "Primary", cell: (s) => (s.isPrimary ? "Yes" : "—") },
                { key: "t", header: "Detected theme", cell: (s) => s.themeName ?? "—" },
              ]} />
            </Card>
          </Section>
        </>
      ) : null}

      {d.view === "methodology" ? (
        <>
          <div className="grid grid--2 section">
            <Card title={`Scoring ${SCORING_VERSION}`}>
              <div className="stack small">
                <p><strong>Page group score</strong> = Σ(weight × result) ÷ Σ(weight) over applicable checks only. Result is 1 (pass), 0 (fail) or a fraction for partial checks. Severity weights: {Object.entries(SEVERITY_WEIGHT).map(([k, v]) => `${k} ${v}`).join(", ")}.</p>
                <p><strong>GEO page score</strong> = weighted mean of measured dimensions: {Object.entries(GEO_DIMENSION_WEIGHT).map(([k, v]) => `${k} ${v}%`).join(", ")}. Dimensions without applicable checks are excluded and reported as not measured.</p>
                <p><strong>Overall page score</strong> = technical {GROUP_WEIGHT.technical}%, on-page {GROUP_WEIGHT.onpage}%, GEO {GROUP_WEIGHT.geo}%, renormalized over available groups.</p>
                <p><strong>Template score</strong> = mean of page scores in the template. <strong>Store score</strong> = weighted mean of template scores: {Object.entries(TEMPLATE_WEIGHT).map(([k, v]) => `${k} ${v}`).join(", ")}.</p>
                <p>Only HTML pages returning 200 without redirect are scored. Redirects, errors and blocked URLs appear as issues, never as zero scores. Scores are proprietary diagnostics — not Google or AI-platform ranking scores.</p>
              </div>
            </Card>
            <Card title="Issue lifecycle">
              <div className="stack small">
                <p>Each finding has a fingerprint (store + rule + URL + element). Re-audits update it instead of duplicating it.</p>
                <p>An open issue becomes <strong>resolved</strong> only when a later audit re-evaluates the same rule on the same URL and it passes. URLs not re-checked keep their status (&ldquo;not checked&rdquo;).</p>
                <p>Ignored issues stay ignored across audits until reopened.</p>
              </div>
            </Card>
          </div>
          <Section title={`Rules (${RULES.length})`} hint={RULES_VERSION}>
            <Card flush>
              <DataTable rows={RULES} rowKey={(r) => r.id} columns={[
                { key: "i", header: "Rule", cell: (r) => <div className="url-cell"><span className="url-cell__path" style={{ whiteSpace: "normal" }}>{r.title}</span><span className="url-cell__title mono">{r.id} v{r.version}</span></div> },
                { key: "s", header: "Severity", cell: (r) => <SeverityBadge severity={r.severity} /> },
                { key: "c", header: "Category", cell: (r) => CATEGORY_LABEL[r.category] },
                { key: "g", header: "Score group", cell: (r) => (r.group === "geo" ? `GEO · ${r.geoDimension}` : r.group === "onpage" ? "On-page" : "Technical") },
                { key: "sc", header: "Scope", cell: (r) => (r.scope === "site" ? "Cross-page" : "Page") },
              ]} />
            </Card>
          </Section>
        </>
      ) : null}
    </Page>
  );
}
