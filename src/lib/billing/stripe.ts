import "server-only"
import { lookupKey, unitAmount, TIER_LABELS, type Currency, type Interval, type Tier } from "./plans"
import { formEncode, type Params } from "./form-encode"
import { productId, SAAS_BUSINESS_TAX_CODE, STRIPE_API_VERSION } from "./stripe-config"

// The few calls Findway makes to Stripe, over its REST API with fetch: no SDK
// to keep up to date for six endpoints. Optional like every integration here:
// without STRIPE_SECRET_KEY the sign-up page says billing is not set up, and
// nothing else changes.

export function stripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_WEBHOOK_SECRET
}


// Stripe Tax, on only once the account has Tax set up and an active
// registration (Dashboard → Tax → Registrations). With no registration Stripe
// quietly collects nothing, so it is a deliberate switch: STRIPE_TAX=1.
export function taxEnabled(): boolean {
  return process.env.STRIPE_TAX === "1"
}

// Tags Findway's Checkout sessions in the Dashboard, to tell this flow's
// results apart from any other.
const INTEGRATION_IDENTIFIER = "findway_official_listing_qhzvmtka"


export class StripeError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message)
  }
}

async function stripe<T>(method: "GET" | "POST", path: string, params: Params = {}, idempotencyKey?: string): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) throw new StripeError("Stripe is not configured", 503)
  const body = formEncode(params)
  const url = `https://api.stripe.com/v1/${path}${method === "GET" && [...body].length ? `?${body}` : ""}`
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Stripe-Version": STRIPE_API_VERSION,
      ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: method === "POST" ? body : undefined,
    cache: "no-store",
  })
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: string } }
  if (!res.ok) throw new StripeError(data.error?.message ?? `Stripe answered ${res.status}`, res.status, data.error?.code)
  return data as T
}

// One Stripe product per tier, so each invoice line names the plan, with its
// monthly and yearly prices in each currency under it. Products are found by
// an id of our own, prices by lookup key, so the amounts live in
// src/lib/billing/plans.ts and nobody copies ids into settings.
const productIds = new Set<string>()

async function ensureProduct(tier: Tier): Promise<string> {
  const id = productId(tier)
  if (productIds.has(id)) return id
  try {
    await stripe("GET", `products/${id}`)
  } catch (err) {
    if (!(err instanceof StripeError) || err.status !== 404) throw err
    await stripe(
      "POST",
      "products",
      { id, name: `Findway Official listing · ${TIER_LABELS[tier]}`, tax_code: SAAS_BUSINESS_TAX_CODE, metadata: { tier } },
      `product-${id}`
    )
  }
  productIds.add(id)
  return id
}

const priceIds = new Map<string, string>()

export async function ensurePrice(tier: Tier, interval: Interval, currency: Currency): Promise<string> {
  const lk = lookupKey(tier, interval, currency)
  const known = priceIds.get(lk)
  if (known) return known
  const found = await stripe<{ data: { id: string }[] }>("GET", "prices", { "lookup_keys[]": lk, active: "true", limit: 1 })
  let id = found.data[0]?.id
  if (!id) {
    const product = await ensureProduct(tier)
    const made = await stripe<{ id: string }>(
      "POST",
      "prices",
      {
        lookup_key: lk,
        product,
        currency,
        unit_amount: unitAmount(tier, interval, currency),
        recurring: { interval },
        tax_behavior: "exclusive",
      },
      `price-${lk}`
    )
    id = made.id
  }
  priceIds.set(lk, id)
  return id
}

export async function createCustomer(input: { name: string; email: string; country: string; orgId: string }): Promise<string> {
  const c = await stripe<{ id: string }>(
    "POST",
    "customers",
    { name: input.name, email: input.email, address: { country: input.country }, metadata: { org_id: input.orgId } },
    `customer-${input.orgId}`
  )
  return c.id
}

export async function updateCustomer(customerId: string, patch: { email?: string; poNumber?: string | null; postcode?: string | null; country?: string }): Promise<void> {
  await stripe("POST", `customers/${customerId}`, {
    ...(patch.email ? { email: patch.email } : {}),
    // Where tax is worked out from, for an invoice customer who never goes
    // through Checkout (which asks for the address itself).
    ...(patch.postcode && patch.country ? { address: { country: patch.country, postal_code: patch.postcode } } : {}),
    // Shown on every invoice: what a purchase order number is for.
    ...(patch.poNumber ? { invoice_settings: { custom_fields: [{ name: "PO number", value: patch.poNumber.slice(0, 30) }] } } : {}),
  })
}

// A customer's VAT number, printed on its invoices and used by Stripe Tax for
// the reverse charge. Stripe checks the format and answers 400 when it is wrong.
export async function addTaxId(customerId: string, country: string, value: string): Promise<void> {
  const type = country === "GB" ? "gb_vat" : "eu_vat"
  await stripe("POST", `customers/${customerId}/tax_ids`, { type, value })
}

// Paying online: card, or a direct debit, or whatever the Stripe account has
// turned on for the customer's country. Stripe chooses, so payment methods
// are switched on in the Stripe dashboard, not here.
export async function createCheckout(input: {
  customerId: string
  priceId: string
  siteId: string
  venueName: string
  successUrl: string
  cancelUrl: string
  // Days free before the first charge; null for none.
  trialDays: number | null
}): Promise<string> {
  const s = await stripe<{ url: string }>(
    "POST",
    "checkout/sessions",
    {
      mode: "subscription",
      customer: input.customerId,
      line_items: [{ price: input.priceId, quantity: 1 }],
      // The site this checkout pays for, read back by the webhook.
      client_reference_id: input.siteId,
      metadata: { site_id: input.siteId },
      integration_identifier: INTEGRATION_IDENTIFIER,
      ...(taxEnabled() ? { automatic_tax: { enabled: true } } : {}),
      subscription_data: {
        metadata: { site_id: input.siteId },
        description: `Findway Official listing · ${input.venueName}`,
        // The card or direct-debit mandate is still taken now, so the first
        // payment is collected when the trial ends without asking again.
        ...(input.trialDays ? { trial_period_days: input.trialDays } : {}),
      },
      customer_update: { address: "auto", name: "auto" },
      billing_address_collection: "required",
      tax_id_collection: { enabled: true },
      allow_promotion_codes: true,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    }
  )
  return s.url
}

const BANK_TRANSFER: Record<Currency, Params> = {
  gbp: { type: "gb_bank_transfer" },
  eur: { type: "eu_bank_transfer", eu_bank_transfer: { country: "NL" } },
  usd: { type: "us_bank_transfer" },
}

// Paying by invoice: Stripe emails an invoice due in 30 days, every month or
// year, with the purchase order number on it. The customer pays by bank
// transfer into account details Stripe gives them alone, so the payment is
// matched to the invoice without anyone reconciling it. Which methods an
// invoice offers (bank transfer, card) is set in the Dashboard (Settings →
// Billing → Invoices → Payment methods), not here.
export async function createInvoiceSubscription(input: { customerId: string; priceId: string; siteId: string; venueName: string; poNumber: string | null; currency: Currency; trialDays: number | null }): Promise<{ id: string; currentPeriodEnd: string | null }> {
  const sub = await stripe<{ id: string; current_period_end?: number; items?: { data?: { current_period_end?: number }[] } }>(
    "POST",
    "subscriptions",
    {
      customer: input.customerId,
      items: [{ price: input.priceId }],
      collection_method: "send_invoice",
      days_until_due: 30,
      // The first invoice is sent when the trial ends.
      ...(input.trialDays ? { trial_period_days: input.trialDays } : {}),
      metadata: { site_id: input.siteId, ...(input.poNumber ? { po_number: input.poNumber } : {}) },
      description: `Findway Official listing · ${input.venueName}${input.poNumber ? ` · PO ${input.poNumber}` : ""}`,
      ...(taxEnabled() ? { automatic_tax: { enabled: true } } : {}),
      payment_settings: {
        payment_method_options: { customer_balance: { funding_type: "bank_transfer", bank_transfer: BANK_TRANSFER[input.currency] } },
      },
    },
    `subscription-${input.siteId}`
  )
  const end = sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end
  return { id: sub.id, currentPeriodEnd: end ? new Date(end * 1000).toISOString().slice(0, 10) : null }
}

// The customer a charge belongs to: a dispute or fraud warning names only the
// charge.
export async function chargeCustomer(chargeId: string): Promise<string | null> {
  const c = await stripe<{ customer?: string | { id?: string } | null }>("GET", `charges/${chargeId}`)
  return typeof c.customer === "string" ? c.customer : (c.customer?.id ?? null)
}

// Stripe's own page for a customer's invoices, payment method, monthly or
// yearly switch and cancelling. What it offers is set in the Stripe dashboard
// (Settings → Billing → Customer portal).
export async function createPortal(customerId: string, returnUrl: string): Promise<string> {
  const s = await stripe<{ url: string }>("POST", "billing_portal/sessions", { customer: customerId, return_url: returnUrl })
  return s.url
}
