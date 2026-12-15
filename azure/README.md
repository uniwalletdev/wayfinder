# Running Findway (wayfinder) on Azure

This repo deploys to **Azure Container Apps** alongside the live
Railway/Vercel deployment. Nothing here changes the live site until you move
the domain.

Third-party services (Clerk, Stripe, Resend, Twilio, Anthropic, ...) don't
move. They keep running where they are, and the Azure copy uses the same keys.

## One-time setup (whole portfolio, ~15 minutes)

1. Activate your Azure subscription with the Microsoft for Startups credits.
   In Cost Management, add a budget alert (e.g. £50/month).
2. Open **Azure Cloud Shell** (portal.azure.com or the Azure iPhone app →
   `>_` → Bash) and paste this single line:
   ```bash
   bash <(curl -sL https://raw.githubusercontent.com/uniwalletdev/wayfinder/azure-prep/azure/bootstrap.sh)
   ```
   No GitHub sign-in is needed. It creates the registry, the Container Apps
   environment, one PostgreSQL server (a database per app), a Key Vault with
   the database URLs, and a passwordless sign-in for GitHub. It ends by
   printing an **AZURE CONFIG** block.
3. Put those values in `azure/config.env` in each repo (Claude can commit
   them from a screenshot). They aren't secrets.

## This repo's variables

They come from **Azure Key Vault**. `azure/import-env.sh` copies each app's
variables from Railway and Vercel into Key Vault (no values are shown), and
`azure/env-map.env` says which Key Vault entry is which. To change a variable,
change it in Key Vault (portal → Key Vault → Secrets) and redeploy.

A GitHub secret of the same name (Settings → Environments → azure) overrides
the Key Vault value, if you ever want that:

| Secret | What |
|---|---|
| `APP_ENV` | Variables from Railway |
| `SOURCE_DATABASE_URL` | Railway Postgres public URL |

**Getting APP_ENV by hand (only if needed):** paste the service's whole variable list as `.env` text.
In Railway: service → Variables → **Raw Editor** → copy. In Vercel:
Project → Settings → Environment Variables → `…` → **Copy .env**, or run
`vercel env pull`. Leave `DATABASE_URL` as it is: the deploy swaps in the
Azure database automatically.

## Deploy

Actions → **Deploy to Azure** → Run workflow. The run summary lists each
service's `https://….azurecontainerapps.io` address. After it's merged to
`main`, every push to `main` also redeploys Azure, so it stays in step with
production.

## Copy the data

Actions → **Copy database to Azure** → type `copy`. This reads the live
database (never writes to it) and replaces the Azure copy. Add the secret
`SOURCE_DATABASE_URL` first: Railway → Postgres → Variables →
`DATABASE_PUBLIC_URL`. Run it now for testing, and again at switch-over.

## Staging vs live

While the `AZURE_LIVE` variable isn't `true`, the Azure copy runs in
**staging mode**:
- Nothing is switched off. Runs in UK South, which keeps the data in the UK (useful for NHS conversations).

**Sign-in on the Azure URLs:** Clerk live keys only work on your own domains,
so signing in on a `*.azurecontainerapps.io` address fails until the domain
points at Azure. To test signed-in pages before that, add a temporary
subdomain (e.g. `azure.yourdomain.com`) as a custom domain on the container
app and as an allowed origin in Clerk.

## Switching over (when you're ready)

1. Run **Copy database to Azure** again, with writes paused on Railway.
2. Stop the Railway service (scale it to 0) so only one copy runs.
3. Set `AZURE_LIVE=true` and run **Deploy to Azure**.
4. Container App → Custom domains → add your domain (the certificate is
   free), then update DNS. Lower the DNS TTL a day before.
5. Stripe and other webhooks need no change if the domain stays the same.
   If they point at a `railway.app` URL, update them in each provider's
   dashboard.
6. Keep Railway (stopped, not deleted) for a week as a fallback.
