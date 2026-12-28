// The banner to show now, if any (src/components/AnnouncementBanner.tsx).
// The same answer for everyone, cached at the edge, so nothing about who
// asked is kept. Any trouble answers "none": a greeting must never get in the
// way of finding a ward.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { LIMITS, rateLimit } from "@/lib/rate-limit"
import { currentBanner } from "@/lib/messages/store"

const answer = (banner: unknown, cache = "public, max-age=60, s-maxage=300") => Response.json({ banner }, { headers: { "Cache-Control": cache } })

export async function GET(request: Request) {
  const limited = rateLimit(request, "announcement", LIMITS.announcement.limit, LIMITS.announcement.windowMs)
  if (limited) return limited
  if (!isDatabaseConfigured()) return answer(null)
  try {
    const m = await currentBanner(new URL(request.url).searchParams.get("in") === "apps" ? "apps" : "website")
    return answer(m && { id: m.id, title: m.title, body: m.body, linkLabel: m.linkLabel, linkUrl: m.linkUrl, endsAt: m.endsAt })
  } catch (err) {
    console.warn("Could not read the banner:", err instanceof Error ? err.message : err)
    return answer(null, "no-store")
  }
}
