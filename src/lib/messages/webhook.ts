import { createHmac, timingSafeEqual } from "node:crypto"

// What the email service (Resend) reports back: delivered, bounced, marked as
// spam. Pure, and unit-tested (scripts/lib-test/messages.test.mjs).

const TOLERANCE_S = 5 * 60

// Resend signs with Svix: base64 HMAC-SHA256 of "id.timestamp.body", keyed by
// the base64 after "whsec_". The header can carry several signatures.
export function verifyWebhook(payload: string, headers: { id: string | null; timestamp: string | null; signature: string | null }, secret: string, nowSeconds: number): boolean {
  const { id, timestamp, signature } = headers
  if (!id || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false
  if (Math.abs(nowSeconds - Number(timestamp)) > TOLERANCE_S) return false
  const key = Buffer.from(secret.trim().replace(/^whsec_/, ""), "base64")
  if (key.length < 16) return false
  const want = createHmac("sha256", key).update(`${id}.${timestamp}.${payload}`).digest()
  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",")
    if (version !== "v1" || !value) return false
    const got = Buffer.from(value, "base64")
    return got.length === want.length && timingSafeEqual(got, want)
  })
}

export interface EmailEvent {
  providerId: string
  outcome: "delivered" | "bounced" | "complained"
  to: string | null
  // Never write to this address again.
  stop: "bounce" | "complaint" | null
}

// The domain of "Findway <hello@news.findway.ai>" or a bare address.
const senderDomain = (from: unknown): string | null =>
  typeof from === "string" ? (/@([^\s@<>]+)>?\s*$/.exec(from)?.[1]?.toLowerCase() ?? null) : null

// `ourSender` is MESSAGES_FROM. The webhook reports on every domain in the
// Resend account, so anything not sent from ours is ignored, never stored.
export function emailEvent(event: unknown, ourSender: string | undefined): EmailEvent | null {
  const e = (event ?? {}) as { type?: unknown; data?: { email_id?: unknown; from?: unknown; to?: unknown; bounce?: { type?: unknown } } }
  const providerId = typeof e.data?.email_id === "string" ? e.data.email_id : null
  if (!providerId) return null
  const ours = senderDomain(ourSender)
  if (!ours || senderDomain(e.data?.from) !== ours) return null
  const first = Array.isArray(e.data?.to) ? e.data.to[0] : e.data?.to
  const to = typeof first === "string" ? first.trim().toLowerCase() : null
  if (e.type === "email.delivered") return { providerId, to, outcome: "delivered", stop: null }
  if (e.type === "email.complained") return { providerId, to, outcome: "complained", stop: "complaint" }
  // A full mailbox is a transient bounce; only a dead address is dropped.
  if (e.type === "email.bounced") return { providerId, to, outcome: "bounced", stop: e.data?.bounce?.type === "Permanent" ? "bounce" : null }
  return null
}
