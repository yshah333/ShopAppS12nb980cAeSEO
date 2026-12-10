# Obzarve SEO & AI Visibility (Shopify app) — Milestone 1

An embedded Shopify app that runs **evidence-based, read-only** technical SEO audits and **GEO (AI-search) readiness** checks on a storefront, and scores the homepage, products, collections and other pages.

**Status:** Milestone 1 of 6 (foundation + crawler + scoring). See `PROJECT_STATUS.md` for what is done and what is next, and `REQUIREMENTS_TRACEABILITY.md` for every requirement in the specification.

> Safety: the app runs in **audit-only mode**, enforced on the server. It cannot change products, metadata, themes, redirects, robots.txt or images. It requests read-only scopes (`read_products`, `read_markets`).

## What works now

- Official Shopify **React Router** template, Admin API **2026-10** (verified against shopify.dev on 2026-12-04), session-token auth, encrypted offline tokens.
- **Crawler**: robots.txt (RFC 9309), sitemap index recursion, internal link discovery, redirect chains/loops, canonical graph, indexability classification, hreflang reciprocity, JSON-LD/microdata, images, broken internal/external links, soft-404s, orphan candidates, duplicate titles/descriptions/content, and **rendered-DOM sampling** (headless Chromium) to detect JavaScript-only content.
- **GEO readiness**: AI crawler access per token (search, retrieval, user-directed, training) from robots.txt, `llms.txt`/`llms-full.txt`/`agents.md` inspection, product and brand entity completeness, policy discoverability, price-consistency evidence.
- **Scoring v1**: Overall, Technical, On-page and GEO scores per page, per template and for the store, with documented weights and denominators (`SCORING_METHODOLOGY.md`).
- **Issues** with stable fingerprints, observed vs expected evidence, open → resolved only after a re-scan verifies it, ignore/reopen, single-URL recheck, CSV export.
- **UI**: dashboard, technical audit, issue drill-down, page explorer and per-page report, GEO readiness, audit history, settings with live system status and methodology.
- **Background jobs**: BullMQ worker, DB-backed crawl frontier, cancel/resume, crash recovery, real progress.

## Prerequisites

- Node.js **22.12+**
- PostgreSQL **14+** and Redis **6+** (or run `docker compose up postgres redis`)
- For rendered-DOM checks: `npx playwright install chromium` (or set `RENDER_ENABLED=false`)
- For embedded mode: a Shopify Partner account, a development store and Shopify CLI (`npm i -g @shopify/cli@latest`)

## 1. Install

```bash
npm install
cp .env.example .env          # then edit DATABASE_URL / REDIS_URL
npm run setup                 # applies SQL migrations in ./drizzle
```

## 2. Run your first real audit (no Shopify setup needed)

The quickest way to audit **WeFlowers** (or any public storefront) is development standalone mode. It runs the UI outside Shopify Admin with a local development shop. Shopify authentication is bypassed in this mode, so it is refused when `NODE_ENV=production`.

```bash
# terminal 1 — background worker (does the crawling)
npm run worker

# terminal 2 — the app
npm run dev:standalone        # http://localhost:3000/app
```

Open http://localhost:3000/app, enter the public WeFlowers URL, and start the audit. The crawl is read-only and polite (2 requests/second by default; robots.txt respected; cart/checkout/account never fetched). Start with **Max URLs = 250** under *Crawl limits*.

Want to try it without touching a live site first? `npm run fixture:store` starts a local test storefront with seeded defects on http://127.0.0.1:4173 (set `CRAWLER_ALLOW_PRIVATE_HOSTS=true` to allow crawling it).

## 3. Run embedded in Shopify Admin

**No local installs possible?** Follow `docs/SETUP_WEFLOWERS.md` — Railway hosting + GitHub Codespaces, entirely in the browser.

```bash
npm run config:link           # link shopify.app.toml to your Partner app
npm run worker                # keep the worker running
npm run dev                   # shopify app dev — tunnels and opens the dev store
```

Install the app on a **development store** first. In embedded mode audits are limited to the store's own domains (primary domain, myshopify domain and Markets web presences). To audit WeFlowers embedded, install the app on the WeFlowers store; it stays read-only.

## Tests

```bash
npm test                      # unit + integration (real Postgres, fixture store, headless Chromium)
npm run test:e2e              # browser tests; needs fixture store + worker + dev:standalone running
npm run check                 # typecheck + lint + tests + production build
```

The integration suite is the specification's crawler acceptance test (02.05). `TEST_RESULTS.md` has the latest results and `docs/screenshots/` the browser screenshots.

## Deploy

See `DEPLOYMENT.md`. In short: one Docker image runs the web app (`npm run docker-start`) or the worker (`npm run worker`); you need PostgreSQL, Redis, `ENCRYPTION_KEY`, and the Shopify credentials.

## Project documents

| File | Purpose |
|---|---|
| `PROJECT_STATUS.md` | Current phase, done / pending / blocked, next tasks |
| `REQUIREMENTS_TRACEABILITY.md` | Every PDF requirement → status, code, tests |
| `ARCHITECTURE.md` | System design, data flow, decisions |
| `DATABASE_SCHEMA.md` | Tables, tenancy, ERD |
| `SCORING_METHODOLOGY.md` | Exact score formulas and rules |
| `UI_API_MAPPING.md` | Route → loader/action → service → tables |
| `SECURITY.md` | Auth, SSRF, encryption, privacy webhooks |
| `SHOPIFY_COMPATIBILITY.md` | API version, scopes, tested environments |
| `KNOWN_LIMITATIONS.md` | What is not done or not verified |
| `DECISION_LOG.md` | Significant decisions and why |
| `TEST_RESULTS.md` | Latest test runs |
| `CLAUDE.md` / `AGENTS.md` | Instructions for AI coding agents continuing the work |
