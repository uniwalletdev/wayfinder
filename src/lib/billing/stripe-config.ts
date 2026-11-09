// What Findway's Stripe account is set up with, shared by the app
// (src/lib/billing/stripe.ts) and the one-off setup script
// (scripts/stripe/setup.mjs), so the two cannot drift apart. Pure.

import type { Tier } from "./plans"

// Every call is made at this API version, so the shapes the webhook reads
// (src/lib/billing/status.ts) do not change under it when Stripe releases a
// new one. The webhook endpoint is created at the same version.
export const STRIPE_API_VERSION = "2026-10-28.endive"

// The Stripe tax code for software sold as a service to businesses.
export const SAAS_BUSINESS_TAX_CODE = "txcd_10103001"

// One product per tier, found again by this id.
export function productId(tier: Tier): string {
  return `findway_official_${tier}`
}

// The events the webhook acts on (src/app/api/stripe/webhook/route.ts).
export const WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "invoice.paid",
  "invoice.overdue",
  "invoice.payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.updated",
  "charge.dispute.created",
  "charge.refunded",
  "radar.early_fraud_warning.created",
] as const

export const WEBHOOK_PATH = "/api/stripe/webhook"
