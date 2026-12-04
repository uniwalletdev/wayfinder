// What a phone sends as a photo map (Snap the hospital map), checked, and
// what the back office lists. Pure: the API, the back office view and
// scripts/lib-test/photo-maps.test.mjs use it; the store is src/lib/photo-maps.ts.

import { parsePlace, parsePlan, parseTrail, MAX_PLACES_PER_REQUEST, PLAN_MAX_BYTES, type PlaceInput } from "./official-edits"
import type { Coordinates } from "./types"

export const PHOTO_SOURCE_PREFIX = "photo:"
const MAX_PLANS = 4
const MAX_TRAILS = 40

// A plan with no bounds is a photo sent as it is (below): not placed on the
// map, so approving it adds nothing; Findway's staff build the map from it.
export type PhotoPlan = Omit<NonNullable<ReturnType<typeof parsePlan>>, "bounds"> & { bounds: NonNullable<ReturnType<typeof parsePlan>>["bounds"] | null }
type Plan = PhotoPlan

// "Send us a photo of the hospital's map": the photo alone, nothing read or
// lined up on the phone. A visitor should not have to place a map to help.
function parsePhoto(v: unknown, i: number): Plan | null {
  const m = typeof v === "string" ? v.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/) : null
  if (!m || Math.floor((m[2].length * 3) / 4) > PLAN_MAX_BYTES) return null
  return { floor: 0, label: `Photo ${i + 1}`, imageType: m[1], imageData: m[2], bounds: null }
}

export interface PhotoMapInput {
  venueId: string
  venueName: string
  source: "web" | "ios" | "android"
  plans: Plan[]
  places: PlaceInput[]
  trails: { floor: number; points: Coordinates[] }[]
}

// What a phone sends, checked: at least one plan or place, within limits.
export function parsePhotoMap(b: Record<string, unknown>): PhotoMapInput | { error: string } {
  const venueId = typeof b.venueId === "string" ? b.venueId.trim() : ""
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/i.test(venueId)) return { error: "bad_venue" }
  const venueName = typeof b.venueName === "string" ? b.venueName.trim().slice(0, 160) : ""
  const source = b.source === "ios" || b.source === "android" ? b.source : "web"
  const placed = (Array.isArray(b.plans) ? b.plans : []).slice(0, MAX_PLANS).map(parsePlan).filter((p): p is NonNullable<ReturnType<typeof parsePlan>> => !!p)
  const photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, MAX_PLANS).map(parsePhoto).filter((p): p is Plan => !!p)
  const plans: Plan[] = placed.length ? placed : photos
  const places = (Array.isArray(b.places) ? b.places : []).slice(0, MAX_PLACES_PER_REQUEST).map(parsePlace).filter((p): p is PlaceInput => !!p)
  const trails = (Array.isArray(b.trails) ? b.trails : [])
    .slice(0, MAX_TRAILS)
    .map(parseTrail)
    .filter((t): t is { floor: number; points: Coordinates[] } => !!t)
  if (!plans.length && !places.length) return { error: "empty" }
  return { venueId, venueName: venueName || venueId, source, plans, places, trails }
}

export interface PhotoMapSummary {
  id: string
  venueId: string
  venueName: string
  source: string
  status: "pending" | "approved" | "rejected"
  createdAt: string
  decidedAt: string | null
  decidedBy: string | null
  note: string | null
  // The plans without their images (fetched one by one for the preview).
  // placed: false for a photo sent as it is, which nothing places on the map.
  plans: { index: number; floor: number; label: string; placed: boolean }[]
  places: { name: string; type: string; floor: number }[]
  trails: number
}

