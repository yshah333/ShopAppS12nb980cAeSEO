# Test results

**Run:** 2026-12-05 (updated after live audit) · Node 22.23 · PostgreSQL 16 · Redis 7 · Chromium (Chrome stable) · Playwright 1.65

| Suite | Command | Result |
|---|---|---|
| TypeScript (strict) | `npm run typecheck` | ✅ pass |
| Lint | `npm run lint` | ✅ pass |
| Unit | `npx vitest run test/unit` | ✅ 67 / 67 |
| Integration — spec acceptance 02.05 | `npx vitest run test/integration` | ✅ 16 / 16 |
| Browser e2e | `npm run test:e2e` | ✅ 12 / 12 |
| Production build | `npm run build` | ✅ pass; no server modules in client bundle |

## Integration acceptance (fixture store, real Postgres, headless Chromium)
Redirect loop (with hop evidence) · redirect chain · 404 + broken link with source anchor · external broken vs working link · canonical → redirect · multiple canonicals · robots-blocked sitemap URL (not fetched) · duplicate titles (collection-scoped product URL correctly excluded) · JavaScript-only content via rendered DOM · orphan product · noindex in sitemap · soft 404 · invalid JSON-LD · JSON-LD vs og:price mismatch · missing alt · missing Product schema · hreflang without return link · blocked AI retrieval bot (training bot not scored) · clean product has no false positives · page/template/store scores with denominators · re-run creates no duplicate issues · **cancelled run resumes (incl. simulated crash rows) without duplicate issues or link edges** · issue resolves only after a full re-scan verifies the fix; single-URL recheck does not resolve cross-page rules.

## Browser e2e (standalone mode)
Onboarding → start audit → live progress → completed; every route rendered at 1440 px and 390 px with no console errors, no failed requests (except navigation-aborted ones) and no horizontal page overflow; dashboard at 1920/1280/1024/768 px; issue drill-down; ignore → reload → still ignored → reopen; recheck creates a real job; page report tabs; server-side search filter.

Screenshots: `docs/screenshots/` (fixture data, clearly labelled "Test fixture" in the UI).

## Live audit
www.weflowers.com, 2026-12-05: 409 URLs, 0 failures, complete crawl. Findings: `docs/audits/weflowers-2026-12-05.md`.

## Environment notes
- One e2e run hit a transient React hydration warning right after a dev-server restart (Vite dependency re-optimization reload); it did not reproduce in three reruns.
- Shopify CDN (Inter font, Polaris/App Bridge scripts) is unreachable in the build sandbox; font requests to `cdn.shopify.com` are excluded from the failed-request check.
- Not run here: embedded install on a development store, live WeFlowers audit (see `KNOWN_LIMITATIONS.md`).
