import "server-only"
import { resendFailure, type Failure, type RenderedEmail } from "./rules"

// Sending email through Resend (resend.com), over its plain HTTP API.
//   RESEND_API_KEY     a sending-only key
//   MESSAGES_FROM      e.g. "Findway <hello@news.findway.ai>", on a domain
//                      verified in Resend
//   MESSAGES_REPLY_TO  optional: where replies go

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY?.trim() && !!process.env.MESSAGES_FROM?.trim()
}

export type SendResult = { ok: true; id: string | null } | { ok: false; failure: Failure; error: string }

export async function sendEmail(input: {
  to: string
  email: RenderedEmail
  // Set for a real send: mail apps show their own Unsubscribe button for it.
  unsubscribeApi: string | null
  // The same key within a day is sent once, however often it is asked for.
  idempotencyKey: string
}): Promise<SendResult> {
  try {
    const replyTo = process.env.MESSAGES_REPLY_TO?.trim()
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY?.trim()}`, "Content-Type": "application/json", "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify({
        from: process.env.MESSAGES_FROM?.trim(),
        to: [input.to],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject: input.email.subject,
        html: input.email.html,
        text: input.email.text,
        ...(input.unsubscribeApi ? { headers: { "List-Unsubscribe": `<${input.unsubscribeApi}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    })
    const data = (await res.json().catch(() => ({}))) as { id?: unknown; message?: unknown }
    if (res.ok) return { ok: true, id: typeof data.id === "string" ? data.id : null }
    return { ok: false, failure: resendFailure(res.status), error: `Resend ${res.status}: ${typeof data.message === "string" ? data.message : "no reason given"}`.slice(0, 300) }
  } catch (err) {
    return { ok: false, failure: "retry", error: `Resend: ${err instanceof Error ? err.message : "unreachable"}`.slice(0, 300) }
  }
}
