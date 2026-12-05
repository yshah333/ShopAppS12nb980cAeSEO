# Install the test app on WeFlowers (browser only — nothing installed on your laptop)

Two app records come from this one codebase:
- **SEO & GEO (WeFlowers)** — test app, created in WeFlowers' organization, installed on WeFlowers now (this guide).
- **SEO & GEO** — the future public App Store app, created later in your Shopify Partner organization (Milestone 6). Never pick "Custom distribution" for that one: the distribution method cannot be changed.

Time: about 45 minutes. You need: GitHub (done), a Railway account, and owner/staff access to WeFlowers with permission to develop apps.

---

## Part A — Hosting on Railway (≈15 min)

1. Go to **railway.com** → *Login with GitHub*.
2. **New Project → Deploy from GitHub repo** → pick **ShopAppS12nb980cAeSEO**. Railway reads `railway.json` and builds the Docker image. This service is the **web app**. (The first deploy fails until the variables below exist — that's expected.)
3. In the project canvas: **+ New → Database → PostgreSQL**, then **+ New → Database → Redis**.
4. Click the web service → **Settings → Networking → Generate Domain**. Copy the address, e.g. `https://shopapps12-production.up.railway.app`. This is your **APP URL**.
5. Web service → **Variables → Raw editor**, paste and fill:
   ```
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   REDIS_URL=${{Redis.REDIS_URL}}
   NODE_ENV=production
   SHOPIFY_APP_URL=<APP URL>
   SCOPES=read_products,read_markets
   RENDER_ENABLED=true
   ENCRYPTION_KEY=<generate in Part B step 2>
   SHOPIFY_API_KEY=<from Part B step 6>
   SHOPIFY_API_SECRET=<from Part B step 6>
   ```
6. **Worker:** **+ New → GitHub Repo →** the same repo. Open it → **Settings → Config-as-code → Railway config file** = `deploy/railway.worker.json` (or set *Custom Start Command* to `npm run worker`). Give it the **same variables** as the web service (you can copy the raw editor content).

## Part B — Shopify setup in GitHub Codespaces (≈20 min)

1. On GitHub, open the repo → **Code → Codespaces → Create codespace on main**. Wait until the terminal prints `Ready.` (≈5 min).
2. Generate the encryption key and paste it into both Railway services as `ENCRYPTION_KEY`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```
   Keep it private. Changing it later logs the store out of the app (sessions can't be decrypted).
3. Create the test app record:
   ```bash
   shopify app config link
   ```
   Open the login link it prints and approve. Choose **WeFlowers' organization** (if it's not listed, open WeFlowers admin → *Settings → Apps → Develop apps* once, then retry). Choose **Create a new app**, name it **SEO & GEO (WeFlowers)**, and when asked for a configuration name type **weflowers**.
4. Write the hosted configuration (replace with your APP URL):
   ```bash
   node scripts/shopify-config.mjs weflowers https://shopapps12-production.up.railway.app
   ```
5. Push the configuration to Shopify:
   ```bash
   shopify app deploy --config weflowers
   ```
   Confirm the release when asked.
6. Get the app credentials:
   ```bash
   shopify app env show --config weflowers
   ```
   Copy `SHOPIFY_API_KEY` and `SHOPIFY_API_SECRET` into **both** Railway services' variables. Railway redeploys automatically.
7. Commit the config so it's saved: `git add shopify.app.weflowers.toml && git commit -m "WeFlowers app config" && git push`.

## Part C — Install and run the first audit (≈5 min)

1. Check the server: open `<APP URL>/healthz` → should show `{"ok":true,...}`.
2. Open **dev.shopify.com** → your app **SEO & GEO (WeFlowers)** → **Installs → Install app** → choose WeFlowers → approve the read-only permissions (products, markets).
3. In WeFlowers admin open **Apps → SEO & GEO (WeFlowers)**. Settings & status should show all dependencies operational and the store's domains verified.
4. **Technical SEO audit → Start audit** with `https://www.weflowers.com`.

## If something goes wrong
- Railway service **Deployments → View logs** for web and worker. Send me the error lines.
- Blank page inside Shopify admin: check `SHOPIFY_APP_URL` matches the Railway domain exactly and Part B step 5 was released.
- "Background worker: Unavailable" on the status page: the worker service isn't running or has different `REDIS_URL`/`DATABASE_URL`.
