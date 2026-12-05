@AGENTS.md

## Claude Code specifics
- The Shopify AI Toolkit plugin is expected (`claude plugin install shopify-ai-toolkit@claude-plugins-official`). Use its skills (`shopify-admin`, `shopify-liquid`, `shopify-use-shopify-cli`, …) to validate GraphQL and theme code.
- Local services for tests: PostgreSQL (`TEST_DATABASE_URL`, default `postgresql://postgres@127.0.0.1:5432/seogeo_test`) and Redis.
- Prefer surgical edits; keep the app runnable after every change; commit after each verified milestone.
