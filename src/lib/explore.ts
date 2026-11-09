// What the map's home sheet works out before anyone opens a hospital: which
// hospitals are nearest, how far away they are in the visitor's own units,
// and which number to call in an emergency.

import { distanceMeters } from "./routing"
import type { Coordinates, VenueSummary } from "./types"

// Countries whose road signs are in miles. Everyone else reads kilometres.
const MILES_COUNTRIES = new Set(["GB", "US", "LR", "MM"])

export function usesMiles(country: string | null | undefined): boolean {
  return !!country && MILES_COUNTRIES.has(country.toUpperCase())
}

// "0.3 mi", "12 mi"; "350 m", "1.2 km", "14 km".
export function formatDistance(meters: number, miles: boolean): string {
  if (!Number.isFinite(meters) || meters < 0) return ""
  if (miles) {
    const mi = meters / 1609.344
    if (mi < 0.1) return "0.1 mi"
    return mi < 10 ? `${mi.toFixed(1)} mi` : `${Math.round(mi).toLocaleString("en-GB")} mi`
  }
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`
  const km = meters / 1000
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km).toLocaleString("en-GB")} km`
}

export interface NearVenue {
  venue: VenueSummary
  distanceM: number
}

// The public hospitals nearest `point`, nearest first. `emergencyOnly` keeps
// those the data says have an emergency department. A hospital listed twice
// (the NHS directory has some under two names, and a mapped hospital is also
// in the directory) shows once, the mapped listing first.
export function nearestHospitals(
  venues: readonly VenueSummary[],
  point: Coordinates,
  { limit = 10, emergencyOnly = false, mappedOnly = false }: { limit?: number; emergencyOnly?: boolean; mappedOnly?: boolean } = {}
): NearVenue[] {
  const all: NearVenue[] = []
  const ids = new Set<string>()
  for (const venue of venues) {
    if (venue.visibility !== "public" || venue.category !== "hospital" || venue.illustrative) continue
    if (emergencyOnly && !venue.emergency) continue
    if (mappedOnly && !venue.mapped) continue
    if (ids.has(venue.id)) continue
    ids.add(venue.id)
    all.push({ venue, distanceM: distanceMeters(point, venue.center) })
  }
  all.sort((a, b) => a.distanceM - b.distanceM || Number(b.venue.mapped) - Number(a.venue.mapped))
  const out: NearVenue[] = []
  for (const near of all) {
    const twin = out.findIndex((kept) => sameHospital(kept.venue, near.venue))
    if (twin >= 0) {
      if (near.venue.mapped && !out[twin].venue.mapped) out[twin] = near
      continue
    }
    out.push(near)
    if (out.length >= limit) break
  }
  return out
}

function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[’'.,()&-]/g, " ")
    .replace(/\b(the|hospital|nhs|site)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

// The same hospital listed twice: within a few hundred metres, and one name
// is the other with words like "The" or "Hospital" added or dropped.
export function sameHospital(a: Pick<VenueSummary, "name" | "center">, b: Pick<VenueSummary, "name" | "center">): boolean {
  if (distanceMeters(a.center, b.center) > 300) return false
  const x = nameKey(a.name)
  const y = nameKey(b.name)
  return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x))
}

// The number to ring in an emergency. 112 works across the EU and on most
// mobile networks elsewhere, so it is the fallback.
const EMERGENCY_NUMBERS: Record<string, string> = {
  GB: "999", IE: "112", US: "911", CA: "911", MX: "911", AU: "000", NZ: "111", IN: "112",
  ZA: "112", NG: "112", JP: "119", KR: "119", CN: "120", HK: "999", SG: "995", AE: "998",
}

export function emergencyNumber(country: string | null | undefined): string {
  return (country && EMERGENCY_NUMBERS[country.toUpperCase()]) || "112"
}

// The short place a hospital is in, for a card: its city if known, else the
// end of its subtitle ("Trust · Street, Town POSTCODE" -> "Town").
export function placeLine(venue: Pick<VenueSummary, "city" | "subtitle" | "postcode">): string {
  if (venue.city) return venue.city
  const sub = venue.subtitle ?? ""
  const tail = sub.split("·").pop()?.trim() ?? ""
  if (!tail || /^NHS Hospital$/i.test(tail) || /^Hospital ·/.test(sub)) return venue.postcode ?? ""
  const parts = tail.split(",").map((p) => p.trim()).filter(Boolean)
  const last = parts[parts.length - 1] ?? ""
  // Drop a trailing UK postcode, keep the town before it.
  return last.replace(/\s+[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i, "").trim() || parts[parts.length - 2] || ""
}
