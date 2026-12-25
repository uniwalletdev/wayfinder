// The email service (Resend) reports what became of each email: delivered,
// bounced, marked as spam. A dead address or a spam report stops all further
// email to it. Signed with RESEND_WEBHOOK_SECRET.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { BODY_LIMITS } from "@/lib/rate-limit"
import { recordOutcome } from "@/lib/messages/store"
import { emailEvent, verifyWebhook } from "@/lib/messages/webhook"

export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim()
  if (!secret || !isDatabaseConfigured()) return new Response("Not configured", { status: 503 })
  // The signature covers the exact bytes sent.
  const payload = await request.text()
  if (payload.length > BODY_LIMITS.messageWebhook) return new Response("Too large", { status: 413 })
  const h = request.headers
  if (!verifyWebhook(payload, { id: h.get("svix-id"), timestamp: h.get("svix-timestamp"), signature: h.get("svix-signature") }, secret, Math.floor(Date.now() / 1000))) {
    return new Response("Bad signature", { status: 400 })
  }
  try {
    const event = emailEvent(JSON.parse(payload), process.env.MESSAGES_FROM)
    if (event) await recordOutcome(event)
    return Response.json({ received: true })
  } catch (err) {
    console.warn("Could not record an email report:", err instanceof Error ? err.message : err)
    return new Response("Failed", { status: 500 })
  }
}
