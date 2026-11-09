// Sends the social posts that are due, in the mode chosen in the back office
// (src/lib/social/autopost.ts). Called every quarter of an hour by
// .github/workflows/social-publish.yml with SOCIAL_SECRET.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300
import { timingSafeEqual } from "node:crypto"
import { isDatabaseConfigured } from "@/lib/db"
import { dispatch } from "@/lib/social/publisher"
import { secretOk } from "@/lib/social/accounts"

function authorised(request: Request): boolean {
  const secret = process.env.SOCIAL_SECRET?.trim() || ""
  if (!secretOk(secret)) return false
  const got = Buffer.from(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "")
  const want = Buffer.from(secret)
  return got.length === want.length && timingSafeEqual(got, want)
}

async function run(request: Request) {
  if (!authorised(request)) return Response.json({ error: "unauthorised" }, { status: 401 })
  if (!isDatabaseConfigured()) return Response.json({ error: "no_database" }, { status: 503 })
  try {
    return Response.json(await dispatch(), { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.warn("Social dispatch failed:", err instanceof Error ? err.message : err)
    return Response.json({ error: "dispatch_failed" }, { status: 500 })
  }
}

export const POST = run
export const GET = run
