# Deployment

One Docker image, two processes:
- **web**: `npm run docker-start` (applies migrations, then serves on port 3000)
- **worker**: `npm run worker` (scale horizontally; `WORKER_CONCURRENCY` per process)

## Requirements
- PostgreSQL 14+ (managed), Redis 6+ (persistence on, `maxmemory-policy noeviction` for BullMQ)
- Environment: see `.env.example`. Production must set `NODE_ENV=production`, `ENCRYPTION_KEY`, Shopify credentials, `SHOPIFY_APP_URL`. Never set `DEV_STANDALONE` or `CRAWLER_ALLOW_PRIVATE_HOSTS` (the app refuses to start).
- Chromium for rendered sampling is installed in the image; set `RENDER_ENABLED=false` to skip.

## Railway (current test hosting)
`railway.json` configures the web service (Dockerfile, `/healthz` health check); `deploy/railway.worker.json` configures the worker. Click-by-click: `docs/SETUP_WEFLOWERS.md`. Before the public App Store launch, confirm the hosting supports Shopify's required IP allowlist (fixed egress IPs or an allowlisted ASN).

## Steps
1. `docker build -t seo-geo-app .`
2. Provision Postgres + Redis; set env vars.
3. Run web and worker containers from the same image.
4. `shopify app deploy` to push app configuration (scopes, webhooks) to Shopify.

## Environments
Use separate Partner apps (or app configs via `shopify app config use`) and databases for development, staging and production.

## Local stack
`docker compose up` starts Postgres, Redis, web and worker.

## Cost notes (initial estimate, to be measured)
A 250-URL audit ≈ 260 storefront requests + up to ~400 link checks + ≤12 headless renders; ~2–4 MB of database rows per audit (bounded snapshots). Measure per-audit CPU and storage in staging before setting plan quotas (M6).
