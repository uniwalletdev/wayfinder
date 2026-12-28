// Stops Findway's emails to one address. POST only: the button on
// /unsubscribe and mail apps' own Unsubscribe (RFC 8058) both post, while a
// security scanner that opens every link in an email only gets.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { LIMITS, rateLimit } from "@/lib/rate-limit"
import { unsubscribe } from "@/lib/messages/store"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  const limited = rateLimit(request, "unsubscribe", LIMITS.unsubscribe.limit, LIMITS.unsubscribe.windowMs)
  if (limited) return limited
  const code = new URL(request.url).searchParams.get("r") ?? ""
  if (!UUID.test(code)) return Response.json({ ok: false, error: "bad_link" }, { status: 400 })
  if (!isDatabaseConfigured()) return Response.json({ ok: false, error: "unavailable" }, { status: 503 })
  try {
    return (await unsubscribe(code)) ? Response.json({ ok: true }) : Response.json({ ok: false, error: "bad_link" }, { status: 404 })
  } catch (err) {
    console.warn("Could not unsubscribe:", err instanceof Error ? err.message : err)
    return Response.json({ ok: false, error: "failed" }, { status: 500 })
  }
}
