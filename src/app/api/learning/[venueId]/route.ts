// What the map has learned about one venue, for routing on a phone: learned
// preferences, closures in force, and the areas and corridors people
// confirmed (src/lib/learning). Public and cached briefly: it holds no
// suggestions and nothing about any device.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured } from "@/lib/db"
import { layerForRouting } from "@/lib/learning/store"
import { VENUE_ID } from "@/lib/billing/edit-route"
import { rateLimit, LIMITS } from "@/lib/rate-limit"

const EMPTY = { zones: [], areas: [], trails: [], generatedAt: null }

export async function GET(request: Request, { params }: { params: Promise<{ venueId: string }> }) {
  const limited = rateLimit(request, "signals", LIMITS.signals.limit, LIMITS.signals.windowMs)
  if (limited) return limited
  const { venueId } = await params
  if (!VENUE_ID.test(venueId)) return Response.json(EMPTY, { status: 404 })
  // No database: nothing learned, which routes exactly as before.
  if (!isDatabaseConfigured()) return Response.json(EMPTY)
  try {
    return Response.json(await layerForRouting(venueId), { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } })
  } catch (err) {
    console.warn("Could not read the learned layer:", err instanceof Error ? err.message : err)
    return Response.json(EMPTY)
  }
}
