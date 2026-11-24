// One of Findway's own maps, as the app's Venue JSON, for the Android and iOS
// apps: they fetch a map from here when the website's copy differs from the one
// they carry (src/lib/live-maps.ts, public/maps-manifest.json). Plan
// images stay as paths under /floorplans, which the app reads from this site.
//
// The maps change only with a deployment, so the edge keeps each one until the
// next. The app asks with the map's fingerprint (?rev=), so a copy cached
// before a change is never served after it.

export const runtime = "nodejs"

import { VENUE_LOADERS } from "@/lib/venues/catalog-data"
import { LIMITS, rateLimit } from "@/lib/rate-limit"

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(request, "maps", LIMITS.maps.limit, LIMITS.maps.windowMs)
  if (limited) return limited
  const { id } = await params
  if (!Object.prototype.hasOwnProperty.call(VENUE_LOADERS, id)) {
    return Response.json({ error: "No such map" }, { status: 404, headers: { "cache-control": "public, max-age=600" } })
  }
  const venue = await VENUE_LOADERS[id]()
  return Response.json(venue, {
    headers: {
      "cache-control": "public, max-age=3600, s-maxage=31536000",
      "access-control-allow-origin": "*",
    },
  })
}
