# Install the app on WeFlowers (browser only — nothing installed on your laptop)

The app is **Obzarve SEO & AI Visibility**. Every app record lives in the **Obzarve Partner organization**, so the client (WeFlowers) can install and use the app but never owns its settings, secret or code. Two app records come from this one codebase:
- **WeFlowers record** (config `weflowers`) — **Custom distribution**, installed on WeFlowers through an install link (this guide).
- **App Store record** (later, Milestone 6) — **Public distribution**. Never pick "Custom distribution" for that one: the distribution method cannot be changed.

Do **not** create the app in WeFlowers' own organization or install it from an *Installs* card: an app created there belongs to the client's organization, whose owner and admins can open its settings and secret in the Dev Dashboard.

Time: about 45 minutes. You need: GitHub (done), a Railway account on the **Pro** plan (static outbound IPs), and the Obzarve Partner organization.

---

## Part A — Hosting on Railway (≈15 min)

1. Go to **railway.com** → *Login with GitHub*.
2. **New Project → Deploy from GitHub repo** → pick **ShopAppS12nb980cAeSEO**. Railway reads `railway.json` and builds the Docker image. This service is the **web app**. (It crashes until the Shopify key and secret exist — expected.)
3. In the project canvas: **+ New → Database → PostgreSQL**, then **+ New → Database → Redis**.
4. Click the web service → **Settings → Networking → Generate Domain**. Copy the address, e.g. `https://shopapps12nb980caeseo-production.up.railway.app`. This is your **APP URL**.
5. Web service → **Variables → Raw editor**, paste and fill. Ignore Railway's *Suggested Variables* (they point at `127.0.0.1`):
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
6. **Worker:** **+ New → GitHub Repo →** the same repo. Open it → **Settings → Custom Start Command** = `npm run worker`. Give it the **same variables** as the web service. It needs no public domain.
7. **Static outbound IPs (web service only).** Upgrade the workspace to **Pro**, then web service → **Settings → Networking → Enable Static IPs** → redeploy. Note the IPv4 addresses shown. Only the web service calls the Shopify Admin API (the worker reads the public storefront only), so the worker doesn't need them.

## Part B — Shopify setup in GitHub Codespaces (≈20 min)

1. On GitHub, open the repo → **Code → Codespaces → Create codespace on main**. Wait until the terminal prints `Ready.` If `shopify` is not found, run `npm install -g @shopify/cli@latest`.
2. Generate the encryption key and paste it into both Railway services as `ENCRYPTION_KEY`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```
   Keep it private. Changing it later logs the store out of the app (sessions can't be decrypted).
3. Create the app record in the Partner organization:
   ```bash
   shopify app config link
   ```
   Open the login link and approve. Choose the **Obzarve** organization → **Create a new app** → name **Obzarve SEO & AI Visibility**. For the configuration name, **delete the pre-filled text first**, then type **weflowers** (the file must be `shopify.app.weflowers.toml`).
4. Write the hosted configuration (use your APP URL):
   ```bash
   node scripts/shopify-config.mjs weflowers https://shopapps12nb980caeseo-production.up.railway.app "Obzarve SEO & AI Visibility"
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
7. Commit the config so it's saved:
   ```bash
   git add shopify.app.weflowers.toml && git commit -m "WeFlowers app config" && git pull --rebase && git push
   ```

## Part C — Allowlist, install link, first audit (≈10 min)

1. Check the server: open `<APP URL>/healthz` → should show `{"ok":true,"db":"up",...}`.
2. **IP allowlist** (required by Shopify before installing a custom app on a store outside your organization): **dev.shopify.com** → Obzarve → the app → **Settings → IP allowlist → IP addresses** → add the Railway static IPs from Part A step 7 → test against recent traffic → turn on enforcement.
3. **Install link:** app **Home → Distribution → Select distribution method → Custom distribution** → enter WeFlowers' `xxxx.myshopify.com` (or `admin.shopify.com/store/xxxx`) address → **Generate link**.
4. Send the link to the WeFlowers store owner (or open it yourself if your staff account on WeFlowers can install apps). They approve the read-only permissions (products, markets).
5. In WeFlowers admin open **Apps → Obzarve SEO & AI Visibility**. Settings & status should show all dependencies operational and the store's domains verified.
6. **Technical SEO audit → Start audit** with `https://www.weflowers.com`.

## If something goes wrong
- Railway service **Deployments → View logs** for web and worker. Send me the error lines.
- Blank page inside Shopify admin: check `SHOPIFY_APP_URL` matches the Railway domain exactly and Part B step 5 was released.
- Admin API calls fail with **403** after enforcement: an outbound address is missing from the IP allowlist (e.g. the service moved region — static IPs change with the region).
- "Background worker: Unavailable" on the status page: the worker service isn't running or has different `REDIS_URL`/`DATABASE_URL`.
