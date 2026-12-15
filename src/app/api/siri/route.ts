// GET /api/siri?hospital=…&place=… → { status, spoken, url }: the answer the
// "Add Findway to Siri" shortcut speaks and opens, for iPhones without the
// Findway app (docs/siri.md). Public map data, no sign-in; nothing asked is
// stored. The same lookup as the MCP server's find_place.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { SEED_VENUES } from "@/lib/venues"
import { siteUrl } from "@/lib/site-url"
import { findPlace } from "@/lib/mcp/hospital-tools"
import { siriAnswer } from "@/lib/siri-answer"
import { rateLimit, LIMITS } from "@/lib/rate-limit"

const HEADERS = { "cache-control": "no-store" }
const MAX = 120

export async function GET(request: Request) {
  const limited = rateLimit(request, "siri", LIMITS.mcp.limit, LIMITS.mcp.windowMs)
  if (limited) return limited
  const params = new URL(request.url).searchParams
  const hospital = (params.get("hospital") ?? "").trim().slice(0, MAX)
  const place = (params.get("place") ?? "").trim().slice(0, MAX)
  if (hospital.length < 2 || !place) {
    return Response.json(
      { status: "missing", spoken: "Say which hospital and which ward, clinic or department you are looking for.", url: null },
      { status: 400, headers: HEADERS }
    )
  }
  const base = siteUrl()
  const answer = siriAnswer(findPlace(SEED_VENUES, hospital, place, base), hospital, place)
  // Links opened from Siri are counted as Siri visits (src/lib/ai-visits.ts).
  if (answer.url?.startsWith(base.origin)) {
    const u = new URL(answer.url)
    u.searchParams.set("via", "siri")
    answer.url = u.toString()
  }
  return Response.json(answer, { headers: HEADERS })
}
