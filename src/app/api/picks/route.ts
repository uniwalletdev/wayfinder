// POST /api/picks { venueId, waypointId, audience }: one route started to a
// place, counted for its hospital by Visiting / Working here and day. No
// device, person or position is stored: only the count goes up. The app sends
// each place once a day (src/lib/pick-client.ts).

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured, query } from "@/lib/db"
import { rateLimit, readCappedJson, LIMITS } from "@/lib/rate-limit"
import { VENUE_ID } from "@/lib/billing/edit-route"
import { sweepExpiredData } from "@/lib/retention"

const WAYPOINT_ID = /^[\w:.-]{1,120}$/

export async function POST(request: Request) {
  const limited = rateLimit(request, "picks", LIMITS.picks.limit, LIMITS.picks.windowMs)
  if (limited) return limited
  const read = await readCappedJson<{ venueId?: unknown; waypointId?: unknown; audience?: unknown }>(request, 2048)
  if (!read.ok) return Response.json({ ok: false }, { status: 400 })
  const { venueId, waypointId, audience } = read.body
  if (typeof venueId !== "string" || !VENUE_ID.test(venueId) || typeof waypointId !== "string" || !WAYPOINT_ID.test(waypointId) || waypointId.startsWith("geo-")) {
    return Response.json({ ok: false }, { status: 400 })
  }
  if (!isDatabaseConfigured()) return Response.json({ ok: true, stored: false })
  sweepExpiredData()
  try {
    await query(
      `insert into public.wf_place_picks (venue_key, waypoint_id, audience, n) values ($1, $2, $3, 1)
       on conflict (venue_key, waypoint_id, audience, day) do update set n = public.wf_place_picks.n + 1`,
      [venueId, waypointId, audience === "staff" ? "staff" : "visitor"]
    )
  } catch (err) {
    console.warn("Could not count a pick:", err instanceof Error ? err.message : err)
    return Response.json({ ok: true, stored: false })
  }
  return Response.json({ ok: true, stored: true })
}
