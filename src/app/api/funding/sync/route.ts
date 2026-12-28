// The scheduled copy of the investor outreach sheet (docs/funding.md). Called
// by .github/workflows/funding-sync.yml with SOCIAL_SECRET, or by a Vercel cron
// job, which sends GET with CRON_SECRET. The workflow's log is public, so the
// answer holds counts only: no fund, no address, no reason.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60
import { timingSafeEqual } from "node:crypto"
import { isDatabaseConfigured } from "@/lib/db"
import { syncOutreach } from "@/lib/funding/outreach-sync"

function authorised(request: Request): boolean {
  const got = Buffer.from(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "")
  return [process.env.SOCIAL_SECRET, process.env.CRON_SECRET].some((value) => {
    const want = Buffer.from(value?.trim() ?? "")
    return want.length >= 32 && got.length === want.length && timingSafeEqual(got, want)
  })
}

async function run(request: Request) {
  if (!authorised(request)) return Response.json({ error: "unauthorised" }, { status: 401 })
  if (!isDatabaseConfigured()) return Response.json({ error: "no_database" }, { status: 503 })
  const result = await syncOutreach()
  if (result.status === "failed") return Response.json({ error: "sync_failed" }, { status: 500 })
  return Response.json(result, { headers: { "Cache-Control": "no-store" } })
}

export const POST = run
export const GET = run
