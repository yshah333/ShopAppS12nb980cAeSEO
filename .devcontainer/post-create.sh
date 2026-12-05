#!/usr/bin/env bash
# One-time setup when the Codespace is created.
# Shopify CLI goes first: it is the one thing the install guide needs here.
# Later steps are best-effort so one failure does not leave the CLI missing.
set -uo pipefail
npm install -g @shopify/cli@latest || echo "WARN: Shopify CLI install failed; run: npm install -g @shopify/cli@latest"
npm ci || echo "WARN: npm ci failed"
# Headless Chromium for rendered-DOM sampling (only needed to run crawls in the Codespace)
sudo env "PATH=$PATH" npx playwright-core install-deps chromium || echo "WARN: Chromium system deps not installed (crawls here will skip rendering)"
npx playwright-core install chromium || echo "WARN: Chromium not installed"
if [ ! -f .env ]; then
  cat > .env <<ENV
DATABASE_URL=postgresql://postgres:postgres@postgres:5432/seogeo
REDIS_URL=redis://redis:6379
SCOPES=read_products,read_markets
RENDER_ENABLED=true
ENCRYPTION_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")
ENV
fi
npm run setup || echo "WARN: database setup failed (is the postgres container up?)"
echo "Ready. Standalone UI: npm run worker & npm run dev:standalone  ·  Shopify: see docs/SETUP_WEFLOWERS.md"
