// Sends the emails and notifications that are due (src/lib/messages/send.ts).
// Called every quarter of an hour by .github/workflows/messages.yml with
// SOCIAL_SECRET, the same key the social posts use.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300
import { timingSafeEqual } from "node:crypto"
import { isDatabaseConfigured } from "@/lib/db"
import { dispatchMessages } from "@/lib/messages/send"
import { secretOk } from "@/lib/social/accounts"

function authorised(request: Request): boolean {
  const secret = process.env.SOCIAL_SECRET?.trim() || ""
  if (!secretOk(secret)) return false
  const got = Buffer.from(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "")
  const want = Buffer.from(secret)
  return got.length === want.length && timingSafeEqual(got, want)
}

export async function POST(request: Request) {
  if (!authorised(request)) return Response.json({ error: "unauthorised" }, { status: 401 })
  if (!isDatabaseConfigured()) return Response.json({ error: "no_database" }, { status: 503 })
  try {
    return Response.json(await dispatchMessages(240_000), { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.warn("Message dispatch failed:", err instanceof Error ? err.message : err)
    return Response.json({ error: "dispatch_failed" }, { status: 500 })
  }
}
