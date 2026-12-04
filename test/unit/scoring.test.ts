import { describe, expect, it } from "vitest";
import { aggregateStore, aggregateTemplate, scorePage } from "../../app/crawler/scoring";
import type { CheckResult } from "../../app/crawler/rules/page-rules";
import { RULES } from "../../app/crawler/rules/registry";

describe("page scoring v1", () => {
  it("excludes non-applicable checks from denominators", () => {
    const s = scorePage([
      { ruleId: "ONP-TITLE-MISSING", status: "pass" }, // critical 10
      { ruleId: "ONP-DESC-MISSING", status: "fail" }, // warning 5
      { ruleId: "SD-ARTICLE", status: "na" },
    ]);
    expect(s.onpage.possible).toBe(15);
    expect(s.onpage.score).toBeCloseTo(66.7, 1);
    expect(s.technical.score).toBeNull(); // no technical checks -> not measured, not 0
    expect(s.overall).toBeCloseTo(66.7, 1); // renormalized over available groups
  });
  it("uses partial credit", () => {
    const s = scorePage([{ ruleId: "IMG-ALT-MISSING", status: "partial", score: 0.5 }]);
    expect(s.onpage.score).toBe(50);
  });
  it("weights GEO dimensions and reports coverage", () => {
    const s = scorePage([
      { ruleId: "GEO-ACCESS-HTTP", status: "pass" }, // access
      { ruleId: "GEO-INDEXABLE", status: "fail" }, // indexability
    ]);
    // access 25 * 100 + indexability 20 * 0 over 45
    expect(s.geo.score).toBeCloseTo(55.6, 1);
    expect(s.geo.dimensionsMeasured).toBe(2);
  });
});

describe("aggregation", () => {
  it("template = mean of pages; store = weighted by template, renormalized", () => {
    const product = aggregateTemplate([
      { group: "product", overall: 80, technical: 80, onpage: 80, geo: 80 },
      { group: "product", overall: 60, technical: 60, onpage: 60, geo: null },
    ]);
    expect(product.overall).toBe(70);
    expect(product.geo).toBe(80);
    const home = aggregateTemplate([{ group: "home", overall: 100, technical: 100, onpage: 100, geo: 100 }]);
    const store = aggregateStore({ product, home });
    // (35*70 + 20*100) / 55
    expect(store.overall).toBeCloseTo(80.9, 1);
    expect(store.pagesScored).toBe(3);
  });
  it("returns null (unmeasured) rather than 0 with no pages", () => {
    expect(aggregateStore({}).overall).toBeNull();
  });
});

describe("rule registry", () => {
  it("has unique IDs and GEO rules declare a dimension", () => {
    const ids = RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of RULES.filter((x) => x.group === "geo")) expect(r.geoDimension).toBeTruthy();
  });
});
