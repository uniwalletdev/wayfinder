import "server-only"
import { siteUrl } from "../site-url"
import { emailConfigured, sendEmail, type SendResult } from "./email"
import { openPush, pushConfigured, type PushSender } from "./push"
import { pickRecipients, renderEmail, type Platform } from "./rules"
import * as store from "./store"
import type { Claimed, Message } from "./store"

// Sends the messages that are due. Called right after someone approves one,
// and every quarter of an hour (.github/workflows/messages.yml) for scheduled
// ones and for whatever an interrupted run left. Safe to run twice at once:
// each recipient is claimed before anything is sent to them.

const MAX_ATTEMPTS = 3
// Resend allows a few requests a second; this stays below its default.
const EMAIL_GAP_MS = 550
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const unsubscribePage = (code: string | null) => new URL(code ? `/unsubscribe?r=${code}` : "/unsubscribe", siteUrl()).href

async function sendOneEmail(m: Message, r: Claimed): Promise<SendResult | "skipped"> {
  if (await store.isOptedOut(r.address)) return "skipped"
  return sendEmail({
    to: r.address,
    email: renderEmail(m, r.org ?? "your hospital", siteUrl().origin, unsubscribePage(r.id)),
    unsubscribeApi: new URL(`/api/messages/unsubscribe?r=${r.id}`, siteUrl()).href,
    idempotencyKey: `message-${r.id}`,
  })
}

async function sendOnePush(push: PushSender, m: Message, r: Claimed): Promise<SendResult | "skipped"> {
  const device = await store.deviceFor(r.address, m.audience)
  if (!device) return "skipped"
  const url = m.linkUrl ? new URL(m.linkUrl, siteUrl()).href : null
  const result = await push.send(device.platform, device.token, { id: m.id, kind: m.audience, title: m.title, body: m.body, url })
  if (!result.ok && result.failure === "gone") await store.forgetDevice(device.token)
  return result
}

export interface DispatchReport {
  messages: { id: string; channel: string; sent: number; failed: number; skipped: number; stopped: string | null }[]
}

export async function dispatchMessages(budgetMs: number): Promise<DispatchReport> {
  const until = Date.now() + budgetMs
  const report: DispatchReport = { messages: [] }
  for (const m of await store.dueMessages()) {
    if (Date.now() >= until) break
    const line = { id: m.id, channel: m.channel, sent: 0, failed: 0, skipped: 0, stopped: null as string | null }
    report.messages.push(line)
    const platforms = (Object.entries(pushConfigured()) as [Platform, boolean][]).filter(([, on]) => on).map(([p]) => p)
    if (m.channel === "email" ? !emailConfigured() : !platforms.length) {
      line.stopped = `${m.channel === "email" ? "Email" : "Notifications"} not set up on this deployment (docs/messages.md)`
      await store.noteError(m.id, line.stopped)
      continue
    }
    if (m.status === "scheduled") {
      if (m.channel === "email") {
        const { send } = pickRecipients(await store.emailContacts(m.audience), await store.optedOut())
        await store.addEmailRecipients(m.id, send)
      } else {
        await store.addPushRecipients(m.id, m.audience, platforms)
      }
      await store.markSending(m.id)
    }

    const push = m.channel === "push" ? openPush() : null
    const one = async (r: Claimed) => {
      let result: SendResult | "skipped"
      try {
        result = push ? await sendOnePush(push, m, r) : await sendOneEmail(m, r)
      } catch (err) {
        result = { ok: false, failure: "retry", error: err instanceof Error ? err.message.slice(0, 300) : "failed" }
      }
      if (result === "skipped") {
        line.skipped++
        await store.settle(r.id, "skipped")
      } else if (result.ok) {
        line.sent++
        await store.settle(r.id, "sent", { providerId: result.id })
      } else if (result.failure === "setup") {
        // Every other send would fail the same way: hold them all.
        line.stopped = result.error
        await store.settle(r.id, "pending", { error: result.error, uncounted: true })
      } else if (result.failure === "retry" && r.attempts < MAX_ATTEMPTS) {
        await store.settle(r.id, "pending", { error: result.error })
      } else {
        line.failed++
        await store.settle(r.id, "failed", { error: result.error })
      }
    }
    try {
      while (Date.now() < until && !line.stopped) {
        const batch = await store.claim(m.id, push ? 50 : 1)
        if (!batch.length) break
        await Promise.all([...batch.map(one), push ? null : wait(EMAIL_GAP_MS)])
      }
    } finally {
      push?.close()
    }
    await store.noteError(m.id, line.stopped)
    await store.finishIfDone(m.id)
  }
  return report
}
