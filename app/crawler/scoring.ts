/**
 * Scoring methodology v1 (C08, G08, 11.04). Documented in SCORING_METHODOLOGY.md.
 *
 * Page score per group = Σ(w·s) / Σ(w) over APPLICABLE checks only
 *   w = severity weight (critical 10, warning 5, notice 2)
 *   s = 1 pass, 0 fail, fraction for partial checks.
 * GEO page score = Σ(Wd·Dd) / Σ(Wd) over GEO dimensions that have at least one
 *   applicable check (access 25, indexability 20, entity 25, answer 20, evidence 10).
 * Overall page score = technical 40%, on-page 35%, GEO 25%, renormalized over
 *   groups that are available.
 * Template score = mean of page scores within the template group.
 * Store score = Σ(Wt·Tt)/Σ(Wt) over template groups with ≥1 scored page
 *   (home 20, product 35, collection 25, pages & blog 15, other 5).
 *
 * These are proprietary diagnostic scores. They are NOT Google or AI-platform
 * ranking scores.
 */
import type { CheckResult } from "./rules/page-rules";
import { RULE_BY_ID, type GeoDimension, type ScoreGroup, type Severity } from "./rules/registry";
import type { TemplateGroup } from "./url";

export const SCORING_VERSION = "scoring-v1.1";

export const SEVERITY_WEIGHT: Record<Severity, number> = { critical: 10, warning: 5, notice: 2 };
export const GEO_DIMENSION_WEIGHT: Record<GeoDimension, number> = { access: 25, indexability: 20, entity: 25, answer: 20, evidence: 10 };
export const GROUP_WEIGHT: Record<ScoreGroup, number> = { technical: 40, onpage: 35, geo: 25 };
export const TEMPLATE_WEIGHT: Record<TemplateGroup, number> = { home: 20, product: 35, collection: 25, content: 15, other: 5 };

export interface Ratio {
  score: number | null; // 0..100
  earned: number;
  possible: number;
  checks: number;
}

export interface PageScore {
  overall: number | null;
  technical: Ratio;
  onpage: Ratio;
  geo: { score: number | null; dimensions: Record<GeoDimension, Ratio>; dimensionsMeasured: number };
  counts: { pass: number; fail: number; partial: number; na: number };
}

const empty = (): Ratio => ({ score: null, earned: 0, possible: 0, checks: 0 });
const finish = (r: Ratio): Ratio => ({ ...r, score: r.possible > 0 ? round1((r.earned / r.possible) * 100) : null });
export const round1 = (n: number) => Math.round(n * 10) / 10;

function valueOf(c: CheckResult): number {
  if (c.status === "pass") return 1;
  if (c.status === "fail") return 0;
  return c.score ?? 0;
}

export function scorePage(checks: CheckResult[]): PageScore {
  const groups: Record<ScoreGroup, Ratio> = { technical: empty(), onpage: empty(), geo: empty() };
  const dims: Record<GeoDimension, Ratio> = { access: empty(), indexability: empty(), entity: empty(), answer: empty(), evidence: empty() };
  const counts = { pass: 0, fail: 0, partial: 0, na: 0 };
  for (const c of checks) {
    counts[c.status]++;
    if (c.status === "na") continue;
    const def = RULE_BY_ID.get(c.ruleId);
    if (!def) continue;
    const w = SEVERITY_WEIGHT[def.severity];
    const v = valueOf(c);
    if (def.group === "geo" && def.geoDimension) {
      const d = dims[def.geoDimension];
      d.earned += w * v;
      d.possible += w;
      d.checks++;
    } else {
      const g = groups[def.group];
      g.earned += w * v;
      g.possible += w;
      g.checks++;
    }
  }
  const technical = finish(groups.technical);
  const onpage = finish(groups.onpage);
  const dimensions = Object.fromEntries(Object.entries(dims).map(([k, v]) => [k, finish(v)])) as Record<GeoDimension, Ratio>;
  let gNum = 0;
  let gDen = 0;
  let measured = 0;
  for (const [k, d] of Object.entries(dimensions) as [GeoDimension, Ratio][]) {
    if (d.score === null) continue;
    measured++;
    gNum += GEO_DIMENSION_WEIGHT[k] * d.score;
    gDen += GEO_DIMENSION_WEIGHT[k];
  }
  const geo = gDen > 0 ? round1(gNum / gDen) : null;
  const parts: [number | null, number][] = [
    [technical.score, GROUP_WEIGHT.technical],
    [onpage.score, GROUP_WEIGHT.onpage],
    [geo, GROUP_WEIGHT.geo],
  ];
  let oNum = 0;
  let oDen = 0;
  for (const [s, w] of parts) {
    if (s === null) continue;
    oNum += s * w;
    oDen += w;
  }
  return {
    overall: oDen > 0 ? round1(oNum / oDen) : null,
    technical,
    onpage,
    geo: { score: geo, dimensions, dimensionsMeasured: measured },
    counts,
  };
}

export interface ScoredPage {
  group: TemplateGroup;
  overall: number | null;
  technical: number | null;
  onpage: number | null;
  geo: number | null;
}

export interface AggregateScore {
  pagesScored: number;
  overall: number | null;
  technical: number | null;
  onpage: number | null;
  geo: number | null;
}

const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? round1(v.reduce((a, b) => a + b, 0) / v.length) : null;
};

export function aggregateTemplate(pages: ScoredPage[]): AggregateScore {
  return {
    pagesScored: pages.length,
    overall: mean(pages.map((p) => p.overall)),
    technical: mean(pages.map((p) => p.technical)),
    onpage: mean(pages.map((p) => p.onpage)),
    geo: mean(pages.map((p) => p.geo)),
  };
}

export function aggregateStore(byTemplate: Partial<Record<TemplateGroup, AggregateScore>>): AggregateScore {
  const pick = (k: keyof Omit<AggregateScore, "pagesScored">) => {
    let num = 0;
    let den = 0;
    for (const [g, agg] of Object.entries(byTemplate) as [TemplateGroup, AggregateScore][]) {
      const v = agg[k];
      if (v === null || agg.pagesScored === 0) continue;
      num += TEMPLATE_WEIGHT[g] * v;
      den += TEMPLATE_WEIGHT[g];
    }
    return den > 0 ? round1(num / den) : null;
  };
  return {
    pagesScored: Object.values(byTemplate).reduce((a, t) => a + (t?.pagesScored ?? 0), 0),
    overall: pick("overall"),
    technical: pick("technical"),
    onpage: pick("onpage"),
    geo: pick("geo"),
  };
}

export function grade(score: number | null): { label: string; tone: "success" | "warning" | "critical" | "neutral" } {
  if (score === null) return { label: "Not measured", tone: "neutral" };
  if (score >= 90) return { label: "Good", tone: "success" };
  if (score >= 70) return { label: "Needs work", tone: "warning" };
  return { label: "Poor", tone: "critical" };
}
