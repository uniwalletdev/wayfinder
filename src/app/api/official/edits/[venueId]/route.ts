// A hospital's edits to its Official map, which the app lays over the map it
// ships (src/lib/official-edits.ts). Public and the same for everyone, so
// cached briefly at the edge. Unless the hospital is Official, only the maps
// approved from visitors' photos (src/lib/photo-maps.ts), so a listing that
// lapses stops changing what patients see.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured } from "@/lib/db"
import { getEdits } from "@/lib/billing/map-edits"
import { liveSiteFor } from "@/lib/billing/store"
import { isOfficial } from "@/lib/billing/status"
import { EMPTY_EDITS } from "@/lib/official-edits"
import { VENUE_ID, fail } from "@/lib/billing/edit-route"
import { rateLimit, LIMITS } from "@/lib/rate-limit"

const CACHE = { "Cache-Control": "public, max-age=60, stale-while-revalidate=600" }

export async function GET(request: Request, { params }: { params: Promise<{ venueId: string }> }) {
  const limited = rateLimit(request, "officialRead", LIMITS.officialRead.limit, LIMITS.officialRead.windowMs)
  if (limited) return limited
  const { venueId } = await params
  if (!VENUE_ID.test(venueId)) return fail(404, "not_found")
  if (!isDatabaseConfigured()) return Response.json(EMPTY_EDITS(venueId), { headers: CACHE })
  try {
    const site = await liveSiteFor(venueId)
    // An Official hospital: all its edits. Any other: only what Findway's
    // staff approved from visitors' photos of its wall map.
    const edits = site && isOfficial(site.status) ? await getEdits(venueId) : await getEdits(venueId, true)
    return Response.json(edits, { headers: CACHE })
  } catch (err) {
    console.warn("Could not read official map edits:", err instanceof Error ? err.message : err)
    return Response.json(EMPTY_EDITS(venueId), { headers: { "Cache-Control": "no-store" } })
  }
}
