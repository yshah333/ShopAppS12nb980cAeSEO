#!/usr/bin/env bash
# One-time setup when the Codespace is created.
set -euo pipefail
npm ci
# Headless Chromium for rendered-DOM sampling (version matched to playwright-core)
sudo env "PATH=$PATH" npx playwright-core install-deps chromium
npx playwright-core install chromium
npm install -g @shopify/cli@latest
if [ ! -f .env ]; then
  cat > .env <<ENV
DATABASE_URL=postgresql://postgres:postgres@postgres:5432/seogeo
REDIS_URL=redis://redis:6379
SCOPES=read_products,read_markets
RENDER_ENABLED=true
ENCRYPTION_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")
ENV
fi
npm run setup
echo "Ready. Standalone UI: npm run worker & npm run dev:standalone  ·  Shopify: see docs/SETUP_WEFLOWERS.md"
