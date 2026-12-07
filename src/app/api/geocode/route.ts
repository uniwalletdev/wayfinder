// Free-text place search. When a typed destination isn't one of the venue's
// known waypoints, the client falls back to this route, which geocodes the query
// via the Mapbox Geocoding API and returns navigable coordinates. We proxy it
// server-side so the access token stays off the client, and keep failures soft
// (an empty list rather than a thrown error). Results are worldwide, biased
// toward the caller's location (passed as `lat`/`lng`) so nearby places rank first.
//
// With `near=1` (search inside a hospital) only places within NEAR_KM of that
// location are returned, and only ones that really match what was typed: a
// visitor at a London hospital searching "blood test" wants the hospital's
// blood tests, or something near it, not "Lood Street" or a street in Germany
// named "Koblerweg". The hospital finder (ExploreSheet) searches worldwide.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { rateLimit, LIMITS } from "@/lib/rate-limit"

const MAPBOX_URL = "https://api.mapbox.com/geocoding/v5/mapbox.places"
const MAX_RESULTS = 6
const NEAR_KM = 5

interface GeocodeResult {
  id: string
  name: string
  description: string
  lat: number
  lng: number
  // What it is: "place" is a city or town, "locality" and "neighborhood" parts
  // of one, "address" and "poi" a street address or a named place.
  kind?: string
  // Its country, as an upper-case ISO code, so choosing a city in another
  // country can show that country's hospitals.
  country?: string
}

interface MapboxFeature {
  id: string
  text: string
  place_name: string
  center: [number, number] // [lng, lat]
  place_type?: string[]
  properties?: { short_code?: string }
  context?: { id: string; short_code?: string }[]
}

// The feature's country code: from its context, or the feature itself when it
// is a country.
function countryOf(f: MapboxFeature): string | undefined {
  const own = f.id.startsWith("country.") ? f.properties?.short_code : undefined
  const code = own ?? f.context?.find((c) => c.id.startsWith("country."))?.short_code
  return code && /^[a-z]{2}$/i.test(code) ? code.toUpperCase() : undefined
}

// Every word typed is in the address, the last one perhaps half typed: "car
// park" is not "Park Walk", nor "blood test" "Testerton Walk".
const wordsOf = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
function hasEveryWord(address: string, typed: string): boolean {
  const have = wordsOf(address)
  const want = wordsOf(typed)
  return want.every((w, i) => (i === want.length - 1 ? have.some((h) => h.startsWith(w)) : have.includes(w)))
}

function kmBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(a)))
}

export async function GET(request: Request) {
  const limited = rateLimit(request, "geocode", LIMITS.geocode.limit, LIMITS.geocode.windowMs)
  if (limited) return limited

  const token = process.env.MAPBOX_ACCESS_TOKEN
  if (!token) {
    // Not an error from the user's perspective — the feature just isn't wired up.
    return Response.json({ results: [], error: "not_configured" }, { status: 200 })
  }

  const sp = new URL(request.url).searchParams
  const q = sp.get("q")?.trim()
  if (!q || q.length < 3) {
    return Response.json({ results: [] }, { status: 200 })
  }

  // Bias toward the caller's location (the active venue's centre or the user's
  // live position) so the nearest match ranks first — worldwide, no country lock.
  const lat = Number(sp.get("lat"))
  const lng = Number(sp.get("lng"))
  const hasPoint = sp.get("lat") !== null && sp.get("lng") !== null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  const near = sp.get("near") === "1" && hasPoint

  const params = new URLSearchParams({
    access_token: token,
    limit: String(MAX_RESULTS),
    autocomplete: "true",
    language: "en",
  })
  if (hasPoint) {
    params.set("proximity", `${lng},${lat}`)
  }
  if (near) {
    const dLat = (NEAR_KM * 1000) / 111_320
    const dLng = (NEAR_KM * 1000) / (111_320 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)))
    const r = (v: number) => v.toFixed(5)
    params.set("bbox", [r(Math.max(-180, lng - dLng)), r(Math.max(-90, lat - dLat)), r(Math.min(180, lng + dLng)), r(Math.min(90, lat + dLat))].join(","))
    // What was typed, not something spelt like it.
    params.set("fuzzyMatch", "false")
  }
  const url = `${MAPBOX_URL}/${encodeURIComponent(q)}.json?${params}`

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 6000)
  try {
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) {
      return Response.json({ results: [], error: "upstream" }, { status: 200 })
    }
    const data = (await res.json()) as { features?: MapboxFeature[] }
    const features = Array.isArray(data.features) ? data.features : []
    const results: GeocodeResult[] = features
      .map((f) => {
        const [lng, lat] = f.center ?? []
        if (typeof lat !== "number" || typeof lng !== "number") return null
        return {
          id: `geo-${f.id}`,
          // `text` is the recognisable label; `place_name` is the full address.
          name: f.text || f.place_name.split(",")[0].trim(),
          description: f.place_name,
          lat,
          lng,
          ...(f.place_type?.[0] ? { kind: f.place_type[0] } : {}),
          ...(countryOf(f) ? { country: countryOf(f) } : {}),
        }
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      // The box is square; the area meant is the circle in it.
      .filter((r) => !near || (kmBetween(lat, lng, r.lat, r.lng) <= NEAR_KM && hasEveryWord(r.description, q)))

    return Response.json({ results }, { status: 200 })
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError"
    return Response.json({ results: [], error: aborted ? "timeout" : "unreachable" }, { status: 200 })
  } finally {
    clearTimeout(timeout)
  }
}
