// A phone's choice about notifications. It sends the address Apple or Google
// gave it and which kinds it wants, and nothing that says whose phone it is.
// Wanting none, or DELETE, removes the row.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { BODY_LIMITS, LIMITS, rateLimit, readCappedJson } from "@/lib/rate-limit"
import { parsePushChoice } from "@/lib/messages/rules"
import { forgetDevice, saveDevice } from "@/lib/messages/store"

async function handle(request: Request, forget: boolean) {
  const limited = rateLimit(request, "push", LIMITS.pushChoice.limit, LIMITS.pushChoice.windowMs)
  if (limited) return limited
  const read = await readCappedJson<Record<string, unknown>>(request, BODY_LIMITS.pushChoice)
  const choice = read.ok ? parsePushChoice(read.body) : null
  if (!choice) return Response.json({ ok: false, error: "bad_request" }, { status: 400 })
  if (!isDatabaseConfigured()) return Response.json({ ok: false, error: "unavailable" }, { status: 503 })
  try {
    if (forget || (!choice.news && !choice.updates)) await forgetDevice(choice.token)
    else await saveDevice(choice)
    return Response.json({ ok: true })
  } catch (err) {
    console.warn("Could not store a notification choice:", err instanceof Error ? err.message : err)
    return Response.json({ ok: false, error: "store_failed" }, { status: 500 })
  }
}

export const POST = (request: Request) => handle(request, false)
export const DELETE = (request: Request) => handle(request, true)
