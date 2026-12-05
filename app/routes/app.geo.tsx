import type { LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData } from "react-router";
import { siteContext } from "../lib/route-helpers.server";
import { geoDimensions, issueGroups, latestRun, scoresForRun } from "../services/reports.server";
import { PURPOSE_LABEL, REGISTRY_REVIEWED, REGISTRY_VERSION, type BotPurpose } from "../crawler/ai-bots";
import { Badge, Banner, Card, EmptyState, ExternalLink, InfoTip, KeyValue, Page, ScoreBar, ScoreRing, Section, SeverityBadge, useHref } from "../ui/components";
import { DataTable, DateTime } from "../ui/data";

type Bot = { token: string; vendor: string; purpose: BotPurpose; surfaces: string; source: string; scored: boolean; allowedAll: boolean; blockedPaths: string[]; verdicts: { path: string; allowed: boolean; matchedAgent: string; rule: string | null }[] };
type DiscoveryFile = { path: string; url: string; status: number | null; present: boolean; servedHtml: boolean; redirected: boolean; contentType: string | null; bytes: number; lines: number; markdownLinks: number; hasH1: boolean; excerpt: string | null };

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { ctx, site } = await siteContext(request);
  if (!site) return { run: null, tz: ctx.shop.timezone } as const;
  const run = await latestRun(ctx.shop.id, site.id, { done: true, full: true });
  if (!run) return { run: null, tz: ctx.shop.timezone } as const;
  const [scores, dims, groups] = await Promise.all([scoresForRun(ctx.shop.id, run.id), geoDimensions(ctx.shop.id, run.id), issueGroups(ctx.shop.id, site.id, { category: "geo", since: run.startedAt })]);
  return {
    tz: ctx.shop.timezone,
    run: { id: run.id, finishedAt: run.finishedAt?.toISOString() ?? null },
    origin: site.origin,
    geo: scores.store?.geo ?? null,
    templates: scores.templates.map((t) => ({ group: t.group, geo: t.geo, pages: t.pagesScored })),
    dims,
    bots: ((run.aiCrawlerAccess as { bots: Bot[] } | null)?.bots ?? []),
    files: (run.discoveryFiles as DiscoveryFile[] | null) ?? [],
    groups: groups.map((g) => ({ ruleId: g.ruleId, n: g.n, title: g.rule.title, severity: g.rule.severity, dim: g.rule.geoDimension, fix: g.rule.fix })),
    passwordProtected: (run.siteFacts as { passwordProtected?: boolean } | null)?.passwordProtected ?? null,
  } as const;
};

const DIMS = [
  ["access", "Crawler access", 25, "Pages respond successfully, the storefront is not password-gated, and robots.txt allows search and AI-retrieval crawlers."],
  ["indexability", "Indexability", 20, "Pages are eligible for search indexes most answer engines ground on (no noindex, not robots-blocked, canonical consistent)."],
  ["entity", "Entity facts", 25, "Products and the brand are described with complete machine-readable facts (name, price, availability, identifiers, logo, profiles)."],
  ["answer", "Answer content", 20, "Key content is present without JavaScript; shipping/returns policies are linked; product descriptions exist."],
  ["evidence", "Evidence consistency", 10, "Structured data agrees with the page's own price and currency metadata."],
] as const;

export default function Geo() {
  const d = useLoaderData<typeof loader>();
  const href = useHref();
  if (!d.run) {
    return (
      <Page title="GEO readiness" subtitle="How ready your storefront is to be discovered, understood and cited by AI search engines.">
        <Card><EmptyState title="No completed audit yet" actions={<Link className="btn btn--primary" to={href("/app/audit")}>Run an audit</Link>}>GEO readiness is calculated from the same crawl as the SEO audit.</EmptyState></Card>
      </Page>
    );
  }
  const scored = d.bots.filter((b) => b.scored);
  const other = d.bots.filter((b) => !b.scored);
  const paths = d.bots[0]?.verdicts.map((v) => v.path) ?? [];
  return (
    <Page title="GEO readiness" subtitle={<>AI-search readiness of <span className="mono">{d.origin}</span> from the audit finished <DateTime value={d.run.finishedAt} tz={d.tz} />.</>}>
      <div className="section">
        <Banner tone="info" title="What this score is — and is not">
          GEO readiness is this app&apos;s transparent diagnostic of technical access, entity facts and answer content. It is not an AI platform&apos;s ranking factor and does not guarantee inclusion or citation in AI answers. Measured AI visibility (mentions and citations in sampled answers) is a separate module arriving in Milestone 5.
        </Banner>
      </div>
      {d.passwordProtected ? <div className="section"><Banner tone="critical" title="Storefront is password protected">No crawler — search or AI — can read the store until the password is removed.</Banner></div> : null}

      <div className="grid grid--main-side section">
        <Card title="Readiness by dimension" sub="Mean across scored pages; weights per specification 11.04">
          <div className="row" style={{ gap: 24, alignItems: "flex-start" }}>
            <ScoreRing score={d.geo} size={96} stroke={8} label="GEO readiness" />
            <div className="stack" style={{ flex: 1, minWidth: 240 }}>
              {DIMS.map(([k, label, w, help]) => (
                <div key={k}>
                  <div className="row row--between small">
                    <span>{label} <span className="muted">({w}%)</span> <InfoTip text={help} /></span>
                    <span className="muted">{d.dims[k] ? `${d.dims[k].pages} pages` : "not measured"}</span>
                  </div>
                  <ScoreBar score={d.dims[k]?.score ?? null} label={label} />
                </div>
              ))}
            </div>
          </div>
        </Card>
        <Card title="By template" flush>
          <DataTable rows={d.templates} rowKey={(t) => t.group} columns={[
            { key: "t", header: "Template", cell: (t) => <Link to={href("/app/pages", { type: t.group === "other" ? null : t.group, sort: "geo", dir: "asc" })}>{({ home: "Homepage", product: "Products", collection: "Collections", content: "Pages & blog", other: "Other" } as Record<string, string>)[t.group]}</Link> },
            { key: "n", header: "Pages", num: true, cell: (t) => t.pages },
            { key: "g", header: "GEO", cell: (t) => <ScoreBar score={t.geo} label="GEO" /> },
          ]} />
        </Card>
      </div>

      <Section title="Recommendations" hint="Open GEO issues, with evidence on each affected URL">
        <Card flush>
          <DataTable
            rows={d.groups}
            rowKey={(g) => g.ruleId}
            empty={<EmptyState title="No open GEO issues" />}
            columns={[
              { key: "s", header: "Severity", width: 110, cell: (g) => <SeverityBadge severity={g.severity} /> },
              { key: "t", header: "Recommendation", cell: (g) => <div className="url-cell"><Link className="url-cell__path" to={href(`/app/audit/rules/${g.ruleId}`)}>{g.title}</Link><span className="url-cell__title" style={{ whiteSpace: "normal" }}>{g.fix}</span></div> },
              { key: "d", header: "Dimension", cell: (g) => <span className="muted">{DIMS.find(([k]) => k === g.dim)?.[1]}</span> },
              { key: "n", header: "URLs", num: true, cell: (g) => g.n },
            ]}
          />
        </Card>
      </Section>

      <Section title="AI crawler access" hint={<>robots.txt evaluated per crawler token at representative paths · registry {REGISTRY_VERSION}</>}>
        <Card flush footer={<span>Registry compiled from vendor documentation; last reviewed {REGISTRY_REVIEWED.date}{REGISTRY_REVIEWED.liveVerified ? "" : " — live re-verification pending"}. Access is evaluated from your robots.txt rules only; this app never spoofs crawler user-agents.</span>}>
          <div className="table-wrap">
            <table className="table matrix">
              <caption className="sr-only">Crawler access by path</caption>
              <thead><tr><th scope="col">Crawler</th><th scope="col">Purpose</th>{paths.map((p) => <th key={p} scope="col" className="mono">{p.replace("/sample", "/…")}</th>)}<th scope="col">Scored</th></tr></thead>
              <tbody>
                {[...scored, ...other].map((b) => (
                  <tr key={b.token}>
                    <td><div className="url-cell"><ExternalLink href={b.source}><span className="mono">{b.token}</span></ExternalLink><span className="url-cell__title">{b.vendor} · {b.surfaces}</span></div></td>
                    <td><Badge tone={b.purpose === "training" ? "neutral" : "primary"}>{PURPOSE_LABEL[b.purpose]}</Badge></td>
                    {b.verdicts.map((v) => (
                      <td key={v.path} className={v.allowed ? "ok" : "blocked"} title={v.rule ?? `No matching rule (group: ${v.matchedAgent})`}>{v.allowed ? "✓ Allowed" : "✕ Blocked"}</td>
                    ))}
                    <td>{b.scored ? "Yes" : <span className="muted">Merchant choice</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </Section>

      <Section title="AI discovery files" hint="Inspected only — Shopify controls root files; this app never creates or redirects them">
        <div className="grid grid--3">
          {d.files.map((f) => (
            <Card key={f.path} title={<span className="mono">{f.path}</span>} actions={f.present ? <Badge tone="success" icon="success">Present</Badge> : <Badge tone="neutral">Not found</Badge>}>
              <KeyValue items={[["HTTP status", f.status ?? "unreachable"], ["Content type", f.contentType], ["Size", f.present ? `${f.bytes} bytes · ${f.lines} lines` : "—"], ["Links", f.present ? f.markdownLinks : "—"], ["Notes", f.servedHtml ? "Served an HTML page (not a text file)" : f.redirected ? "Redirects" : f.present && !f.hasH1 ? "No top-level # heading" : "—"]]} />
              {f.excerpt ? <pre className="code" style={{ marginTop: 12, maxHeight: 160 }}>{f.excerpt}</pre> : null}
            </Card>
          ))}
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>Reported for information only and not scored: no major AI engine has confirmed using llms.txt or agents.md.</p>
      </Section>
    </Page>
  );
}
