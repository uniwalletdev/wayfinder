// One message: edit a draft, send yourself a test, approve it to go out (now
// or later), stop it, or delete a draft.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300
import { after } from "next/server"
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail, failed, body } from "@/lib/backoffice/http"
import { emailConfigured, sendEmail } from "@/lib/messages/email"
import { pushConfigured } from "@/lib/messages/push"
import { parseMessage, parseWhen, renderEmail } from "@/lib/messages/rules"
import { dispatchMessages, unsubscribePage } from "@/lib/messages/send"
import { approve, cancel, deleteDraft, getMessage, updateDraft } from "@/lib/messages/store"
import { siteUrl } from "@/lib/site-url"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Ctx = { params: Promise<{ id: string }> }

const run = () => after(() => dispatchMessages(240_000).catch((err) => console.warn("Sending messages failed:", err instanceof Error ? err.message : err)))
const changed = () => fail(409, "changed", { reason: "This message has already been approved or removed. Reload the page." })

export async function PATCH(request: Request, { params }: Ctx) {
  const { staff, response } = await requireStaff(request, "messages.send")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const { id } = await params
  if (!UUID.test(id)) return fail(404, "not_found")
  const b = (await body(request)) ?? {}
  try {
    const m = await getMessage(id)
    if (!m) return fail(404, "not_found", { reason: "That message no longer exists" })
    const log = (action: string, detail: Record<string, unknown> = {}) => audit(staff, `message.${action}`, id, { channel: m.channel, title: m.title, ...detail })

    if (b.action === "edit") {
      const parsed = parseMessage(b)
      if (!parsed.ok) return fail(400, "bad_message", { reason: parsed.reason })
      if (!(await updateDraft(id, parsed.message))) return changed()
      await log("update", { title: parsed.message.title })
      return ok({ ok: true })
    }

    if (b.action === "test") {
      if (m.channel !== "email") return fail(400, "bad_action")
      if (!emailConfigured()) return fail(503, "not_set_up", { reason: "Email is not set up yet: see docs/messages.md" })
      if (!staff.email) return fail(400, "no_email", { reason: "Your account has no email address to send a test to" })
      const email = renderEmail(m, "Example Hospital", siteUrl().origin, unsubscribePage(null))
      const sent = await sendEmail({ to: staff.email, email: { ...email, subject: `[Test] ${email.subject}` }, unsubscribeApi: null, idempotencyKey: `test-${id}-${Date.now()}` })
      if (!sent.ok) return fail(502, "send_failed", { reason: sent.error })
      await log("test")
      return ok({ ok: true, to: staff.email })
    }

    if (b.action === "approve") {
      const when = parseWhen(b.sendAt, Date.now())
      if (!when.ok) return fail(400, "bad_time", { reason: when.reason })
      let ends: Date | null = null
      if (m.channel === "banner") {
        const e = typeof b.endsAt === "string" ? new Date(b.endsAt) : null
        if (!e || Number.isNaN(e.getTime()) || e <= when.at) return fail(400, "bad_time", { reason: "Choose when the banner comes down, after it goes up" })
        if (e.getTime() > when.at.getTime() + 60 * 86_400_000) return fail(400, "bad_time", { reason: "A banner can stay up for 60 days at most" })
        ends = e
      } else {
        const push = pushConfigured()
        if (m.channel === "email" ? !emailConfigured() : !push.ios && !push.android) return fail(503, "not_set_up", { reason: `${m.channel === "email" ? "Email" : "Notifications"} not set up yet: see docs/messages.md` })
      }
      if (!(await approve(id, staff.email ?? staff.userId, when.at, ends))) return changed()
      await log("approve", { sendAt: when.at.toISOString(), audience: m.audience })
      if (m.channel !== "banner" && when.at.getTime() <= Date.now() + 1000) run()
      return ok({ ok: true })
    }

    // Carry on with a send that stopped part way, once its cause is fixed.
    if (b.action === "continue") {
      if (m.status !== "sending" && m.status !== "scheduled") return changed()
      run()
      return ok({ ok: true })
    }

    if (b.action === "cancel") {
      if (!(await cancel(id))) return changed()
      await log("cancel")
      return ok({ ok: true })
    }
    return fail(400, "bad_action")
  } catch (err) {
    return failed("change message", err)
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  const { staff, response } = await requireStaff(request, "messages.send")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const { id } = await params
  if (!UUID.test(id)) return fail(404, "not_found")
  try {
    const m = await getMessage(id)
    if (!m || !(await deleteDraft(id))) return changed()
    await audit(staff, "message.delete", id, { channel: m.channel, title: m.title })
    return ok({ ok: true })
  } catch (err) {
    return failed("delete message", err)
  }
}
