// Usage counts from the website and the apps (src/lib/usage.ts): which
// moments happened, and in the apps whether this is the phone's first open of
// the day, week or month. Nothing identifying is read except, for a website
// page view, the address and browser, turned into a code that lasts a day
// (src/lib/usage-counts.ts) and never stored as such. Answered at once; the
// counting happens after.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { after } from "next/server"
import { isDatabaseConfigured } from "@/lib/db"
import { parseUsageReport, dayOf } from "@/lib/usage"
import { recordUsage, recordWebVisitor } from "@/lib/usage-counts"
import { rateLimit, LIMITS } from "@/lib/rate-limit"

const MAX_BODY = 1000
const NOT_A_PERSON = /bot|crawl|spider|slurp|preview|headless|lighthouse|curl|wget|python|node-fetch|go-http|okhttp|java\//i

export async function POST(request: Request) {
  const limited = rateLimit(request, "usage", LIMITS.usage.limit, LIMITS.usage.windowMs)
  if (limited) return limited
  const raw = await request.text().catch(() => "")
  if (!raw || raw.length > MAX_BODY) return new Response(null, { status: 400 })
  let report
  try {
    report = parseUsageReport(JSON.parse(raw))
  } catch {
    report = null
  }
  if (!report) return new Response(null, { status: 400 })
  const ua = request.headers.get("user-agent") ?? ""
  if (!isDatabaseConfigured() || !ua || NOT_A_PERSON.test(ua)) return new Response(null, { status: 204 })

  const day = dayOf(new Date())
  const c = (request.headers.get("x-vercel-ip-country") ?? "").toUpperCase()
  const country = /^[A-Z]{2}$/.test(c) ? c : "ZZ"
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim()
  const r = report
  after(async () => {
    try {
      await recordUsage(r, { day, country })
      if (r.surface === "web" && r.events?.page_view && ip) await recordWebVisitor(day, ip, ua, country)
    } catch (err) {
      console.warn("Could not count usage:", err instanceof Error ? err.message : err)
    }
  })
  return new Response(null, { status: 204 })
}
