// Messages to customers and app users: the list with how each went, who a new
// one would reach, and starting a draft. Nothing here sends anything.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail, failed, body } from "@/lib/backoffice/http"
import { emailConfigured } from "@/lib/messages/email"
import { pushConfigured } from "@/lib/messages/push"
import { AUDIENCES, parseMessage, pickRecipients } from "@/lib/messages/rules"
import { createMessage, emailContacts, listMessages, optedOut, optoutCount, pushCounts } from "@/lib/messages/store"
import { secretOk } from "@/lib/social/accounts"

export async function GET(request: Request) {
  const { staff, response } = await requireStaff(request, "messages.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  try {
    const [messages, out, optouts, phones, ...contacts] = await Promise.all([
      listMessages(), optedOut(), optoutCount(), pushCounts(), ...AUDIENCES.email.map((a) => emailContacts(a.value)),
    ])
    const push = pushConfigured()
    const reachable = phones.filter((p) => push[p.platform])
    return ok({
      messages,
      reach: {
        email: Object.fromEntries(
          AUDIENCES.email.map((a, i) => {
            const r = pickRecipients(contacts[i], out)
            return [a.value, { send: r.send.length, personal: r.personal, optedOut: r.optedOut }]
          }),
        ),
        push: { news: reachable.reduce((n, p) => n + p.news, 0), updates: reachable.reduce((n, p) => n + p.updates, 0) },
      },
      optouts,
      setup: { email: emailConfigured(), push, scheduling: secretOk(process.env.SOCIAL_SECRET?.trim() || "") },
      testTo: staff.email,
    })
  } catch (err) {
    return failed("list messages", err)
  }
}

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "messages.send")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const parsed = parseMessage((await body(request)) ?? {})
  if (!parsed.ok) return fail(400, "bad_message", { reason: parsed.reason })
  try {
    const message = await createMessage(parsed.message, staff.email ?? staff.userId)
    await audit(staff, "message.create", message.id, { channel: message.channel, title: message.title })
    return ok({ ok: true, message })
  } catch (err) {
    return failed("save message", err)
  }
}
