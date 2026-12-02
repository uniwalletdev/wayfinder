// What a phone sends as a photo map (Snap the hospital map), checked, and
// what the back office lists. Pure: the API, the back office view and
// scripts/lib-test/photo-maps.test.mjs use it; the store is src/lib/photo-maps.ts.

import { parsePlace, parsePlan, parseTrail, MAX_PLACES_PER_REQUEST, type PlaceInput } from "./official-edits"
import type { Coordinates } from "./types"

export const PHOTO_SOURCE_PREFIX = "photo:"
const MAX_PLANS = 4
const MAX_TRAILS = 40

export type PhotoPlan = NonNullable<ReturnType<typeof parsePlan>>
type Plan = PhotoPlan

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
  const plans = (Array.isArray(b.plans) ? b.plans : []).slice(0, MAX_PLANS).map(parsePlan).filter((p): p is Plan => !!p)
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
  plans: { index: number; floor: number; label: string }[]
  places: { name: string; type: string; floor: number }[]
  trails: number
}

