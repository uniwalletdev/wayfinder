// Stripe tells Findway what happened to a hospital's payments: a checkout
// completed, an invoice paid or overdue, a subscription changed or ended.
// Each event moves the site's status (src/lib/billing/status.ts), which is
// what makes it Official in the app or not. Signed with STRIPE_WEBHOOK_SECRET;
// anything unsigned, stale or tampered with is refused.
//
// Disputes, refunds and early fraud warnings change no listing but are
// written to the audit log against the hospital, for staff to handle in
// Stripe; a customer's changed email follows into Findway.
//
// In the Stripe dashboard (Developers → Webhooks) point an endpoint at
// <site>/api/stripe/webhook, at API version STRIPE_API_VERSION
// (src/lib/billing/stripe.ts), with the events listed in
// docs/subscriptions.md.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured, query } from "@/lib/db"
import { customerEmailFromEvent, riskFromEvent, updateFromEvent, verifyStripeSignature } from "@/lib/billing/status"
import { applyUpdate, firstDelivery, forgetDelivery, orgByCustomer, setBillingEmailByCustomer } from "@/lib/billing/store"
import { chargeCustomer } from "@/lib/billing/stripe"
import { BODY_LIMITS } from "@/lib/rate-limit"

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret || !isDatabaseConfigured()) return new Response("Billing is not configured", { status: 503 })
  // The signature covers the exact bytes Stripe sent, so read them as text
  // before anything parses them.
  const payload = await request.text()
  if (payload.length > BODY_LIMITS.stripeWebhook) return new Response("Too large", { status: 413 })
  if (!verifyStripeSignature(payload, request.headers.get("stripe-signature"), secret, Math.floor(Date.now() / 1000))) {
    return new Response("Bad signature", { status: 400 })
  }
  let event: { id?: unknown; type?: unknown; data?: unknown }
  try {
    event = JSON.parse(payload)
  } catch {
    return new Response("Bad JSON", { status: 400 })
  }
  const id = typeof event.id === "string" ? event.id : null
  const type = typeof event.type === "string" ? event.type : ""
  const update = updateFromEvent(event)
  const risk = riskFromEvent(event)
  const email = customerEmailFromEvent(event)
  // Nothing Findway acts on: acknowledged, so Stripe does not retry it.
  if (!id || (!update && !risk && !email)) return Response.json({ received: true })
  const record = (action: string, target: string | null, detail: Record<string, unknown>) =>
    query("insert into public.backoffice_audit (actor_id, actor_email, action, target, detail) values ('stripe', null, $1, $2, $3)", [action, target, JSON.stringify(detail)])
  try {
    if (!(await firstDelivery(id, type))) return Response.json({ received: true, duplicate: true })
    if (update) {
      const changed = await applyUpdate(update, type)
      if (changed) await record("billing.status", changed.siteId, { event: type, from: changed.from, to: changed.to })
    }
    if (risk) {
      const customerId = risk.customerId ?? (risk.chargeId ? await chargeCustomer(risk.chargeId) : null)
      const org = customerId ? await orgByCustomer(customerId) : null
      // Only Findway's own customers: the account may sell other things too.
      if (org) await record(`billing.${risk.kind}`, org.id, { name: org.name, customerId, chargeId: risk.chargeId, amount: risk.amount, currency: risk.currency })
    }
    if (email && (await setBillingEmailByCustomer(email.customerId, email.email))) {
      const org = await orgByCustomer(email.customerId)
      if (org) await record("billing.email", org.id, { name: org.name, email: email.email })
    }
    return Response.json({ received: true })
  } catch (err) {
    // Stripe retries a failed delivery for days: let it, and let the retry
    // be applied rather than skipped as a duplicate.
    console.warn("Could not apply a Stripe event:", err instanceof Error ? err.message : err)
    await forgetDelivery(id).catch(() => {})
    return new Response("Failed", { status: 500 })
  }
}
