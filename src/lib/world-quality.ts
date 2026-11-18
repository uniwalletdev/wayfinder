import type { Coordinates, SurveyTrail, Venue } from "./types"
import { distanceMeters } from "./routing"
import { slugify } from "./hospital-pages"

// How good an indoor map from OpenStreetMap is (scripts/world/lib/indoor.mjs
// builds them from volunteers' indoor mapping). It ranges from a whole
// hospital, every clinic named and the corridors drawn, to a handful of rooms
// on one floor. This rates each one so that:
//   - only maps worth reading get an indexed web page (src/app/hospitals);
//   - the back office can rank them (Indoor maps), and see which are good
//     enough to promote and which hospitals are worth asking for their own map.
// Pure: tested in scripts/lib-test/world-quality.test.mjs.

export interface IndoorStats {
  // Places a visitor can be guided to.
  places: number
  // Of those, how many different names: "Toilets" ten times is one.
  named: number
  floors: number
  // Corridor drawn for routes to follow, in metres.
  corridorM: number
}

export type IndoorTier = "good" | "usable" | "thin"

export const TIER_LABELS: Record<IndoorTier, string> = {
  good: "Good",
  usable: "Usable",
  thin: "Thin",
}

function lengthOf(points: Coordinates[]): number {
  let m = 0
  for (let i = 1; i < points.length; i++) m += distanceMeters(points[i - 1], points[i])
  return m
}

export function indoorStats(v: { waypoints?: { name?: string }[] | null; floorPlans?: unknown[] | null; trails?: SurveyTrail[] | null }): IndoorStats {
  const names = (v.waypoints ?? []).map((w) => (w.name ?? "").trim().toLowerCase()).filter(Boolean)
  return {
    places: v.waypoints?.length ?? 0,
    named: new Set(names).size,
    floors: v.floorPlans?.length ?? 0,
    corridorM: Math.round((v.trails ?? []).reduce((s, t) => s + (Array.isArray(t.points) ? lengthOf(t.points) : 0), 0)),
  }
}

// Good: a hospital you can find your way round, with 20 or more different
// places and corridors to follow. Usable: enough to help, with 8 or more
// places and some corridor. Thin: a start someone made; it works in the app
// but is not worth a page in a search engine's index.
export function indoorTier(s: IndoorStats): IndoorTier {
  if (s.named >= 20 && s.corridorM >= 150) return "good"
  if (s.named >= 8 && s.corridorM >= 30) return "usable"
  return "thin"
}

// One number to sort by: different places count most, then floors, then how
// much corridor there is to route along.
export function indoorScore(s: IndoorStats): number {
  return Math.round(s.named * 2 + s.floors * 5 + Math.min(s.corridorM, 3000) / 20)
}

export const isIndexable = (tier: IndoorTier) => tier !== "thin"

export interface SlugInput {
  id: string
  name: string
  city?: string | null
  country: string
}

// A page address for each map: the hospital's name, then its town when two
// share a name (or one already has a page among Findway's own maps), then its
// id. Ids are sorted first, so the same set of maps always gets the same
// addresses, whatever order the database returns them in.
export function worldSlugs(rows: SlugInput[], taken: Set<string>): Map<string, string> {
  const sorted = [...rows].sort((a, b) => a.id.localeCompare(b.id))
  const base = new Map<string, number>()
  for (const r of sorted) {
    const s = slugify(r.name) || slugify(r.id)
    base.set(s, (base.get(s) ?? 0) + 1)
  }
  const used = new Set(taken)
  const out = new Map<string, string>()
  for (const r of sorted) {
    const name = slugify(r.name) || slugify(r.id)
    const place = slugify(r.city ?? "") || r.country.toLowerCase()
    const candidates = [
      ...((base.get(name) ?? 0) === 1 ? [name] : []),
      `${name}-${place}`,
      `${name}-${slugify(r.id)}`,
    ]
    const slug = candidates.find((c) => !used.has(c)) ?? `${name}-${slugify(r.id)}`
    used.add(slug)
    out.set(r.id, slug)
  }
  return out
}

// The venue as its page shows it: the hospital's own street, town and
// postcode from the directory (the map's subtitle is the town and a credit,
// not an address), and who runs it where OpenStreetMap says.
export function pageVenue(v: Venue, row: { street?: string | null; city?: string | null; postcode?: string | null; operator?: string | null }): Venue {
  return {
    ...v,
    subtitle: row.operator ?? "",
    ...(row.street ? { address: [row.street] } : {}),
    ...(row.city ? { city: row.city } : {}),
    ...(row.postcode ? { postcode: row.postcode } : {}),
  }
}
