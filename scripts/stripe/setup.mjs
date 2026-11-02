// Sets a Stripe account up for Findway's hospital subscriptions, from your own
// computer, in one run. Safe to run again: it finds what is already there.
//
//   STRIPE_SECRET_KEY=sk_test_… node scripts/stripe/setup.mjs --site https://your-site.example
//   … add --check to only report, changing nothing.
//
// What it does (docs/subscriptions.md explains each):
//   1. creates the products (one per tier) and their monthly and yearly
//      prices in pounds, euros and dollars, from src/lib/billing/plans.ts;
//   2. creates the webhook endpoint at <site>/api/stripe/webhook with the
//      events Findway acts on, and prints its signing secret;
//   3. sets up the customer portal: invoices, payment method, billing
//      details, monthly/yearly switch, cancel at period end;
//   4. reports Stripe Tax: whether it is on and which registrations are
//      active. It never adds a registration: only you can register with a
//      tax authority.
// Then it prints the few settings only the Dashboard has.
//
// The key is read from the environment and sent only to api.stripe.com. Run
// it with a secret key, or a restricted key with write on Products, Prices,
// Webhook Endpoints and Customer portal, and read on Tax settings.
import { register } from "node:module"

register(new URL("../lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)
const SRC = new URL("../../src/lib/billing/", import.meta.url)
// By file: URL, not path: a Windows path (C:\…) is not a valid module specifier.
const plans = await import(new URL("plans.ts", SRC).href)
const config = await import(new URL("stripe-config.ts", SRC).href)
const { formEncode } = await import(new URL("form-encode.ts", SRC).href)

const args = process.argv.slice(2)
const check = args.includes("--check")
const siteArg = args[args.indexOf("--site") + 1]
const key = process.env.STRIPE_SECRET_KEY?.trim()

function stop(message) {
  console.error(`\n✗ ${message}\n`)
  process.exit(1)
}

if (!key || !/^(sk|rk)_(test|live)_/.test(key)) stop("Set STRIPE_SECRET_KEY to your Stripe secret or restricted key (sk_… or rk_…).")
if (!args.includes("--site") || !siteArg) stop("Pass your site's address: --site https://your-site.example")
let site
try {
  site = new URL(siteArg).origin
} catch {
  stop(`${siteArg} is not a web address.`)
}
if (!site.startsWith("https://")) stop("Stripe only sends webhooks to https addresses.")
const live = key.includes("_live_")
// Only for testing the script against a stand-in server.
const API = (process.env.STRIPE_API_BASE || "https://api.stripe.com").replace(/\/+$/, "")

async function stripe(method, path, params = {}) {
  const body = formEncode(params)
  const url = `${API}/v1/${path}${method === "GET" && [...body].length ? `?${body}` : ""}`
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Stripe-Version": config.STRIPE_API_VERSION,
      ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: method === "POST" ? body : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.error?.message ?? `Stripe answered ${res.status}`)
    err.status = res.status
    throw err
  }
  return data
}

const done = (s) => console.log(`  ✓ ${s}`)
const todo = (s) => console.log(`  • ${s}`)
const warn = (s) => console.log(`  ! ${s}`)
const would = (s) => console.log(`  ○ would ${s}`)

console.log(`\nFindway × Stripe setup — ${live ? "LIVE mode" : "test mode"}${check ? " (check only, changing nothing)" : ""}`)
console.log(`Site: ${site}`)

// ── 1. Products and prices ─────────────────────────────────────────────────
console.log("\n1. Products and prices")
const priceIdsByProduct = {}
for (const tier of plans.TIERS) {
  const id = config.productId(tier)
  let exists = true
  try {
    await stripe("GET", `products/${id}`)
  } catch (err) {
    if (err.status !== 404) throw err
    exists = false
  }
  if (!exists) {
    if (check) would(`create product ${id}`)
    else {
      await stripe("POST", "products", { id, name: `Findway Official listing · ${plans.TIER_LABELS[tier]}`, tax_code: config.SAAS_BUSINESS_TAX_CODE, metadata: { tier } })
      done(`created product “${plans.TIER_LABELS[tier]}”`)
    }
  } else done(`product “${plans.TIER_LABELS[tier]}” is there`)
  priceIdsByProduct[id] = []
  for (const interval of plans.INTERVALS) {
    for (const currency of plans.CURRENCIES) {
      const lk = plans.lookupKey(tier, interval, currency)
      const found = await stripe("GET", "prices", { "lookup_keys[]": lk, active: "true", limit: 1 })
      let priceId = found.data[0]?.id
      if (!priceId && !check) {
        const made = await stripe("POST", "prices", {
          lookup_key: lk,
          product: id,
          currency,
          unit_amount: plans.unitAmount(tier, interval, currency),
          recurring: { interval },
          tax_behavior: "exclusive",
        })
        priceId = made.id
      }
      if (priceId) priceIdsByProduct[id].push(priceId)
      else would(`create price ${lk}`)
    }
  }
  if (!check) done(`${priceIdsByProduct[id].length} prices for ${plans.TIER_LABELS[tier]} (monthly and yearly; GBP, EUR, USD)`)
}

// ── 2. Webhook ─────────────────────────────────────────────────────────────
console.log("\n2. Webhook")
const hookUrl = `${site}${config.WEBHOOK_PATH}`
const hooks = await stripe("GET", "webhook_endpoints", { limit: 100 })
const hook = hooks.data.find((h) => h.url === hookUrl)
let webhookSecret = null
if (hook) {
  const missing = config.WEBHOOK_EVENTS.filter((e) => !hook.enabled_events.includes(e) && !hook.enabled_events.includes("*"))
  if (missing.length && !check) {
    await stripe("POST", `webhook_endpoints/${hook.id}`, { enabled_events: [...new Set([...hook.enabled_events, ...config.WEBHOOK_EVENTS])] })
    done(`endpoint ${hookUrl} is there; added ${missing.length} event(s)`)
  } else if (missing.length) would(`add ${missing.join(", ")} to the endpoint`)
  else done(`endpoint ${hookUrl} is there with every event`)
  if (hook.api_version && hook.api_version !== config.STRIPE_API_VERSION) {
    warn(`it is on API version ${hook.api_version}, not ${config.STRIPE_API_VERSION}. Delete it in the Dashboard and run this again to recreate it.`)
  }
  if (hook.status !== "enabled") warn(`it is ${hook.status}: enable it in Developers → Webhooks.`)
  todo("its signing secret is shown in the Dashboard (Developers → Webhooks → the endpoint → Signing secret); STRIPE_WEBHOOK_SECRET in Vercel must match it")
} else if (check) {
  would(`create endpoint ${hookUrl}`)
} else {
  const made = await stripe("POST", "webhook_endpoints", {
    url: hookUrl,
    enabled_events: [...config.WEBHOOK_EVENTS],
    api_version: config.STRIPE_API_VERSION,
    description: "Findway hospital subscriptions",
  })
  webhookSecret = made.secret
  done(`created endpoint ${hookUrl}`)
}

// ── 3. Customer portal ───────────────────────────────────────────────────────
console.log("\n3. Customer portal")
const portalParams = {
  business_profile: {
    headline: "Manage your hospital’s Findway Official listing",
    privacy_policy_url: `${site}/privacy`,
    terms_of_service_url: `${site}/for-hospitals/terms`,
  },
  default_return_url: `${site}/for-hospitals/account`,
  features: {
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    customer_update: { enabled: true, allowed_updates: ["email", "address", "name", "tax_id"] },
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    subscription_update: {
      enabled: true,
      default_allowed_updates: ["price"],
      proration_behavior: "create_prorations",
      products: Object.entries(priceIdsByProduct).map(([product, prices]) => ({ product, prices })),
    },
  },
}
const portals = await stripe("GET", "billing_portal/configurations", { is_default: "true", limit: 1 })
if (check) would(portals.data[0] ? "update the default portal configuration" : "create the portal configuration")
else if (portals.data[0]) {
  await stripe("POST", `billing_portal/configurations/${portals.data[0].id}`, portalParams)
  done("updated the default portal: invoices, payment method, billing details, monthly/yearly switch, cancel at period end")
} else {
  await stripe("POST", "billing_portal/configurations", portalParams)
  done("created the portal: invoices, payment method, billing details, monthly/yearly switch, cancel at period end")
}

// ── 4. Tax ─────────────────────────────────────────────────────────────────
console.log("\n4. Stripe Tax")
let taxReady = false
try {
  const settings = await stripe("GET", "tax/settings")
  const regs = await stripe("GET", "tax/registrations", { status: "active", limit: 100 })
  if (settings.status === "active") done("Stripe Tax is on")
  else todo(`Stripe Tax is ${settings.status}: finish it in Tax → Settings (origin address and default tax behaviour)`)
  if (regs.data.length) {
    done(`active registrations: ${regs.data.map((r) => r.country + (r.country_options?.[r.country.toLowerCase()]?.type ? ` (${r.country_options[r.country.toLowerCase()].type})` : "")).join(", ")}`)
  } else {
    todo("no active tax registrations. Add the ones you hold (UK VAT first; EU OSS for EU customers) in Tax → Registrations. Ask your accountant which apply.")
  }
  taxReady = settings.status === "active" && regs.data.length > 0
} catch (err) {
  warn(`could not read the tax settings (${err.message}). With a restricted key, give it read on Tax settings and registrations.`)
}

// ── What is left ─────────────────────────────────────────────────────────────
console.log("\nIn Vercel (Project → Settings → Environment Variables), then redeploy:")
if (webhookSecret) {
  console.log(`  STRIPE_WEBHOOK_SECRET = ${webhookSecret}`)
  console.log("    (shown once here; it is also under Developers → Webhooks → the endpoint → Signing secret)")
} else console.log("  STRIPE_WEBHOOK_SECRET = the endpoint's signing secret, if not set already")
console.log(taxReady ? "  STRIPE_TAX = 1   (Tax is on and you have an active registration)" : "  STRIPE_TAX: leave unset until Tax is on and a registration is active")
console.log("  Also needed: DATABASE_URL, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY")
console.log("  (Findway does not use a Stripe publishable key: payment happens on Stripe's own pages.)")

console.log("\nIn the Stripe Dashboard (no API for these):")
todo("Settings → Payment methods: turn on Bacs Direct Debit and SEPA Direct Debit beside cards")
todo("Settings → Billing → Invoices → Payment methods: turn on Bank transfer")
todo("Settings → Billing → Subscriptions and emails: email invoices and overdue reminders; remind customers 7 days before a free trial ends; cancel a subscription 30 days after an invoice is overdue; Smart Retries on")
todo("Settings → Public details and Branding: your business name, logo and support email, shown on invoices and checkout")
console.log(`\nThen sign a test hospital up at ${site}/for-hospitals${live ? "" : " with the test card 4242 4242 4242 4242"}.\n`)
