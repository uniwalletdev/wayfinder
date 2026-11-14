"use client"
import { IS_APP_SHELL, apiUrl } from "./app-shell"
import type { OfficialEdits } from "./official-edits"
import type { FloorPlan, RestrictedArea, SurveyTrail, Waypoint } from "./types"

// The app's side of hospitals' Official map edits (src/lib/official-edits.ts):
// fetching a hospital's edits to lay over its map, keeping the last copy for
// offline use, and publishing what its staff change.

const KEY = (venueId: string) => `findway.officialEdits.${venueId}`

function withApiUrls(e: OfficialEdits): OfficialEdits {
  return { ...e, plans: e.plans.map((p) => ({ ...p, imageUrl: p.imageUrl.startsWith("/") ? apiUrl(p.imageUrl) : p.imageUrl })) }
}

// The edits last seen for a hospital, so its map looks the same offline.
export function cachedEdits(venueId: string): OfficialEdits | null {
  try {
    const raw = localStorage.getItem(KEY(venueId))
    const e = raw ? (JSON.parse(raw) as OfficialEdits) : null
    return e && e.venueId === venueId ? e : null
  } catch {
    return null
  }
}

function remember(e: OfficialEdits): void {
  try {
    if (e.places.length || e.plans.length || e.trails.length || e.areas?.length) localStorage.setItem(KEY(e.venueId), JSON.stringify(e))
    else localStorage.removeItem(KEY(e.venueId))
  } catch {}
}

// A hospital's edits. `fresh` skips the edge cache, for an editor who has just
// published. null when offline or unreachable: keep whatever was shown.
export async function loadEdits(venueId: string, fresh = false): Promise<OfficialEdits | null> {
  try {
    const res = await fetch(apiUrl(`/api/official/edits/${encodeURIComponent(venueId)}${fresh ? `?fresh=${Date.now()}` : ""}`), fresh ? { cache: "no-store" } : undefined)
    if (!res.ok) return null
    const e = withApiUrls((await res.json()) as OfficialEdits)
    remember(e)
    return e
  } catch {
    return null
  }
}

// Whether the signed-in person manages this hospital's Official map. Website
// only: nobody signs in inside the apps.
export async function editAccess(venueId: string): Promise<{ orgName: string } | null> {
  if (IS_APP_SHELL || !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) return null
  try {
    const res = await fetch(`/api/official/edits/${encodeURIComponent(venueId)}/access`, { cache: "no-store" })
    const d = (await res.json()) as { canEdit?: boolean; orgName?: string }
    return d.canEdit && d.orgName ? { orgName: d.orgName } : null
  } catch {
    return null
  }
}

export type PublishResult = { ok: true; rejected?: number } | { ok: false; error: string }

async function send(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<PublishResult> {
  try {
    const res = await fetch(`/api/official/edits/${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    const d = (await res.json().catch(() => ({}))) as { error?: string; rejected?: number }
    return res.ok ? { ok: true, rejected: d.rejected } : { ok: false, error: d.error ?? "failed" }
  } catch {
    return { ok: false, error: "offline" }
  }
}

const v = (id: string) => encodeURIComponent(id)

export function publishPlaces(venueId: string, places: Waypoint[]): Promise<PublishResult> {
  return send("POST", `${v(venueId)}/places`, {
    places: places.map((p) => ({ name: p.name, type: p.type, coordinates: p.coordinates, floor: p.floor, description: p.description ?? null })),
  })
}

export function publishPlaceChange(
  venueId: string,
  placeId: string,
  change: { name?: string; type?: string; description?: string | null; coordinates?: { lat: number; lng: number }; floor?: number }
): Promise<PublishResult> {
  return send("PATCH", `${v(venueId)}/places/${v(placeId)}`, change)
}

export function publishPlaceRemoval(venueId: string, placeId: string): Promise<PublishResult> {
  return send("DELETE", `${v(venueId)}/places/${v(placeId)}`)
}

export function publishTrails(venueId: string, trails: SurveyTrail[]): Promise<PublishResult> {
  return send("POST", `${v(venueId)}/trails`, { trails: trails.filter((t) => t.points.length >= 2).map((t) => ({ floor: t.floor, points: t.points })) })
}

export function publishArea(venueId: string, area: Pick<RestrictedArea, "floor" | "polygon" | "kind" | "label">): Promise<PublishResult> {
  return send("POST", `${v(venueId)}/areas`, { areas: [{ floor: area.floor, polygon: area.polygon, kind: area.kind, label: area.label ?? null }] })
}

export function publishAreaRemoval(venueId: string, areaId: string): Promise<PublishResult> {
  return send("DELETE", `${v(venueId)}/areas/${v(areaId)}`)
}

export function publishPlan(venueId: string, plan: FloorPlan): Promise<PublishResult> {
  return send("POST", `${v(venueId)}/plans`, { floor: plan.floor, label: plan.label, image: plan.imageUrl, bounds: plan.bounds })
}

// What the map suggests for this hospital from how people use it
// (src/lib/learning), for its map managers to approve or dismiss.
export interface LearningSuggestion {
  id: string
  kind: string
  floor?: number
  why: string
  devices: number
  reports: number
  lastSeen: string
}

export async function loadSuggestions(venueId: string): Promise<LearningSuggestion[] | null> {
  try {
    const res = await fetch(`/api/official/learning/${v(venueId)}`)
    if (!res.ok) return null
    const d = (await res.json()) as { items?: LearningSuggestion[] }
    return Array.isArray(d.items) ? d.items : []
  } catch {
    return null
  }
}

export async function decideSuggestion(venueId: string, suggestionId: string, decision: "approved" | "rejected"): Promise<{ ok: true; done: string } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/official/learning/${v(venueId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ suggestionId, decision }),
    })
    const d = (await res.json().catch(() => ({}))) as { done?: string; error?: string }
    return res.ok ? { ok: true, done: d.done ?? "Recorded." } : { ok: false, error: d.error ?? "failed" }
  } catch {
    return { ok: false, error: "offline" }
  }
}

export function publishErrorText(error: string): string {
  switch (error) {
    case "offline":
      return "You seem to be offline. Nothing was published; try again when you’re connected."
    case "name_not_allowed":
      return "That name isn’t allowed on a public map."
    case "not_an_editor":
    case "signed_out":
      return "Only managers of this hospital’s Official listing can change its map. Sign in with your work email."
    case "too_large":
      return "That file is too large to publish. Use an image under 5 MB."
    default:
      return error.length > 3 && /\s/.test(error) ? error : "Something went wrong publishing it. Please try again."
  }
}
