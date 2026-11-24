import type { Venue, VenueSummary } from "./types"

// Inside the Android and iOS apps, Findway's own maps follow the website.
//
// The apps carry a copy of every map, so a hospital opens instantly and works
// with no signal. Every build (website and app) also writes
// /maps-manifest.json: every map with a fingerprint of what it is drawn from
// (scripts/maps/lib/maps-manifest.mjs). The app reads its own copy and the
// website's, then:
//   - a map whose fingerprint is the same opens from the app;
//   - a map the website has improved since the app was built is fetched from
//     /api/maps/<id>, its plans from the website too;
//   - a map added since then is listed and fetched the same way;
//   - offline, or if the website cannot be reached, the app's copy is used.
// The website itself is always current, so none of this runs there
// (src/lib/venues/catalog.ts).
//
// Pure: tested in scripts/lib-test/live-maps.test.mjs.

export const MAPS_MANIFEST_PATH = "/maps-manifest.json"

export type ShippedSummary = VenueSummary & { rev: string }

const isFiniteNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n)

function isPoint(p: unknown): boolean {
  const c = p as { lat?: unknown; lng?: unknown } | null
  return !!c && typeof c === "object" && isFiniteNumber(c.lat) && isFiniteNumber(c.lng)
}

function isShippedSummary(x: unknown): x is ShippedSummary {
  const v = x as Record<string, unknown> | null
  return (
    !!v &&
    typeof v === "object" &&
    typeof v.id === "string" &&
    v.id !== "" &&
    typeof v.name === "string" &&
    typeof v.rev === "string" &&
    v.rev !== "" &&
    isPoint(v.center)
  )
}

// The maps a manifest lists, or null when it is not one (missing, an error
// page, an empty list). Entries that are not maps are left out.
export function parseMapsManifest(raw: unknown): ShippedSummary[] | null {
  const venues = (raw as { venues?: unknown } | null)?.venues
  if (!Array.isArray(venues)) return null
  const out = venues.filter(isShippedSummary)
  return out.length ? out : null
}

// The fingerprint of the website's copy of a map, when that is the one to
// open: the website lists it and the app's copy differs, or the app has none.
// null to open the app's own copy.
export function liveRevToFetch(id: string, live: Map<string, ShippedSummary> | null, bundled: Map<string, string>): string | null {
  const theirs = live?.get(id)
  if (!theirs) return null
  return bundled.get(id) === theirs.rev ? null : theirs.rev
}

// Whether what the website sent is the map asked for, with what the map needs
// to draw it: places with positions, and plans with an image and bounds.
export function isVenueFor(raw: unknown, id: string): raw is Venue {
  const v = raw as Record<string, unknown> | null
  if (!v || typeof v !== "object" || v.id !== id || typeof v.name !== "string" || !isPoint(v.center)) return false
  if (!Array.isArray(v.floorPlans) || !Array.isArray(v.waypoints)) return false
  const plansOk = v.floorPlans.every((p: unknown) => {
    const plan = p as { imageUrl?: unknown; bounds?: unknown } | null
    return !!plan && typeof plan.imageUrl === "string" && Array.isArray(plan.bounds) && plan.bounds.length === 2
  })
  const placesOk = v.waypoints.every((w: unknown) => {
    const place = w as { id?: unknown; coordinates?: unknown; floor?: unknown } | null
    return !!place && typeof place.id === "string" && isPoint(place.coordinates) && isFiniteNumber(place.floor)
  })
  return plansOk && placesOk
}

// The mapped venues the app lists. With the website's list: its order and
// its maps, each the app's own summary where the map is the same, else the
// website's with its thumbnail fetched from the website. Without it
// (offline), the app's own list.
export function shippedSummaries(
  bundled: VenueSummary[],
  live: ShippedSummary[] | null,
  bundledRevs: Map<string, string>,
  absolute: (path: string) => string,
): VenueSummary[] {
  if (!live) return bundled
  const own = new Map(bundled.map((v) => [v.id, v]))
  return live.map(({ rev, ...summary }) => {
    const mine = own.get(summary.id)
    if (mine && bundledRevs.get(summary.id) === rev) return mine
    return summary.preview?.startsWith("/") ? { ...summary, preview: absolute(summary.preview) } : summary
  })
}
