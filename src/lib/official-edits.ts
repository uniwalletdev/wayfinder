import type { Coordinates, FloorPlan, RestrictedArea, SurveyTrail, Venue, Waypoint, WaypointType } from "./types"

// The changes a hospital's own staff make to its Official map, published for
// every visitor. The map Findway ships (a bundled hospital, the NHS directory,
// the world data) stays as it is; these edits are kept apart on the server
// and laid over it wherever the hospital is shown, the same way edits made on
// one device are laid over it (WayfinderApp.tsx). Pure: shared by the app,
// the API routes and scripts/lib-test/official-edits.test.mjs.

export interface OfficialPlace {
  id: string
  // Set when the row changes a place the shipped map already has: a rename,
  // a move, new details, or (hidden) taking it off the map.
  baseId: string | null
  hidden: boolean
  name: string
  type: WaypointType
  coordinates: Coordinates
  floor: number
  description: string | null
  // Staff only / everyone, as the hospital set it; null: read from the name.
  staffOnly?: boolean | null
}

export interface OfficialPlan {
  id: string
  floor: number
  label: string
  imageUrl: string
  bounds: [[number, number], [number, number]]
}

export interface OfficialTrail {
  id: string
  floor: number
  points: Coordinates[]
}

// A part of a floor the hospital marks staff only or closed (RestrictedArea).
export interface OfficialArea {
  id: string
  floor: number
  polygon: Coordinates[]
  kind: "staff" | "closed"
  label: string | null
}

export interface OfficialEdits {
  venueId: string
  places: OfficialPlace[]
  plans: OfficialPlan[]
  trails: OfficialTrail[]
  // Optional: edits cached on a device before areas existed have none.
  areas?: OfficialArea[]
  updatedAt: string | null
}

export const EMPTY_EDITS = (venueId: string): OfficialEdits => ({ venueId, places: [], plans: [], trails: [], areas: [], updatedAt: null })

export function hasEdits(e: OfficialEdits | null | undefined): boolean {
  return !!e && (e.places.length > 0 || e.plans.length > 0 || e.trails.length > 0 || (e.areas?.length ?? 0) > 0)
}

// The venue as everyone sees it once the hospital's edits are applied:
// - a hidden place is gone, and a changed one replaces the shipped one where
//   it stood in the list (so search and quick access keep its place);
// - new places come after the shipped ones;
// - an uploaded plan replaces the shipped plan for its floor;
// - walked routes join the venue's corridor network;
// - staff-only and closed areas join the map's own.
export function applyOfficialEdits(venue: Venue, edits: OfficialEdits | null | undefined): Venue {
  if (!edits || edits.venueId !== venue.id || !hasEdits(edits)) return venue
  const changed = new Map<string, OfficialPlace>()
  for (const p of edits.places) if (p.baseId) changed.set(p.baseId, p)
  const waypoints: Waypoint[] = []
  // Quick access names places: a renamed one keeps its shortcut under its new
  // name, and one taken off loses it.
  const renamed = new Map<string, string | null>()
  for (const w of venue.waypoints) {
    const c = changed.get(w.id)
    if (c) renamed.set(w.name, c.hidden ? null : c.name)
    if (!c) waypoints.push(w)
    else if (!c.hidden) waypoints.push({ ...w, name: c.name, type: c.type, coordinates: c.coordinates, floor: c.floor, ...(c.description != null ? { description: c.description } : {}), ...(c.staffOnly != null ? { staffOnly: c.staffOnly } : {}) })
  }
  for (const p of edits.places) {
    if (p.baseId || p.hidden) continue
    waypoints.push({ id: p.id, name: p.name, type: p.type, coordinates: p.coordinates, floor: p.floor, ...(p.description ? { description: p.description } : {}), ...(p.staffOnly != null ? { staffOnly: p.staffOnly } : {}) })
  }
  const byFloor = new Map<number, FloorPlan>()
  for (const fp of venue.floorPlans) byFloor.set(fp.floor, fp)
  for (const fp of edits.plans) byFloor.set(fp.floor, { id: fp.id, floor: fp.floor, label: fp.label, imageUrl: fp.imageUrl, bounds: fp.bounds })
  const trails: SurveyTrail[] = [...(venue.trails ?? []), ...edits.trails.map((t) => ({ id: t.id, floor: t.floor, points: t.points }))]
  const quickAccess = venue.quickAccess?.flatMap((name) => {
    const to = renamed.has(name) ? renamed.get(name) : name
    return to ? [to] : []
  })
  const areas: RestrictedArea[] = (edits.areas ?? []).map((a) => ({
    id: a.id,
    floor: a.floor,
    polygon: a.polygon,
    kind: a.kind,
    ...(a.label ? { label: a.label } : {}),
    source: "official" as const,
  }))
  const restrictedAreas = areas.length ? [...(venue.restrictedAreas ?? []), ...areas] : venue.restrictedAreas
  return { ...venue, waypoints, floorPlans: [...byFloor.values()], trails, ...(quickAccess ? { quickAccess } : {}), ...(restrictedAreas ? { restrictedAreas } : {}) }
}

// ---- checking what staff send ----------------------------------------------

export const PLACE_TYPES: readonly WaypointType[] = ["ward", "department", "lift", "stairs", "toilet", "exit", "reception", "canteen", "pharmacy", "other"]
export const NAME_MAX = 200
export const DESCRIPTION_MAX = 500
export const MAX_PLACES_PER_REQUEST = 500
export const MAX_PLACES_PER_VENUE = 3000
export const MAX_TRAIL_POINTS = 2000
export const PLAN_MAX_BYTES = 5 * 1024 * 1024
export const MAX_AREA_POINTS = 50
export const AREA_LABEL_MAX = 80
// Bigger than any floor, smaller than a slip of the finger across the map.
const AREA_MAX_SPAN_DEG = 0.02

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "")

export function parseCoordinates(v: unknown): Coordinates | null {
  if (!v || typeof v !== "object") return null
  const { lat, lng } = v as Record<string, unknown>
  return typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    ? { lat, lng }
    : null
}

export function parseFloor(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= -10 && v <= 200 ? v : null
}

export interface PlaceInput {
  name: string
  type: WaypointType
  coordinates: Coordinates
  floor: number
  description: string | null
  staffOnly?: boolean | null
}

// A place as sent by the app. Unknown types become "other", as they do for
// shared venues.
export function parsePlace(v: unknown): PlaceInput | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const name = text(o.name, NAME_MAX)
  const coordinates = parseCoordinates(o.coordinates)
  const floor = parseFloor(o.floor)
  if (!name || !coordinates || floor == null) return null
  const type = (PLACE_TYPES as readonly string[]).includes(o.type as string) ? (o.type as WaypointType) : "other"
  const staffOnly = typeof o.staffOnly === "boolean" ? o.staffOnly : null
  return { name, type, coordinates, floor, description: text(o.description, DESCRIPTION_MAX) || null, staffOnly }
}

// A change to one place: any of these fields, or hidden to take it off.
export interface PlaceChange {
  name?: string
  type?: WaypointType
  coordinates?: Coordinates
  floor?: number
  description?: string | null
  staffOnly?: boolean | null
  hidden?: boolean
}

export function parsePlaceChange(v: unknown): PlaceChange | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const out: PlaceChange = {}
  if (o.name !== undefined) {
    const name = text(o.name, NAME_MAX)
    if (!name) return null
    out.name = name
  }
  if (o.type !== undefined) {
    if (!(PLACE_TYPES as readonly string[]).includes(o.type as string)) return null
    out.type = o.type as WaypointType
  }
  if (o.coordinates !== undefined) {
    const c = parseCoordinates(o.coordinates)
    if (!c) return null
    out.coordinates = c
  }
  if (o.floor !== undefined) {
    const f = parseFloor(o.floor)
    if (f == null) return null
    out.floor = f
  }
  if (o.description !== undefined) out.description = o.description === null ? null : text(o.description, DESCRIPTION_MAX) || null
  if (o.staffOnly !== undefined) {
    if (o.staffOnly !== null && typeof o.staffOnly !== "boolean") return null
    out.staffOnly = o.staffOnly as boolean | null
  }
  if (o.hidden !== undefined) {
    if (typeof o.hidden !== "boolean") return null
    out.hidden = o.hidden
  }
  return Object.keys(out).length ? out : null
}

// A place's current state with a change applied: what is stored for it.
export function changedPlace(current: PlaceInput, change: PlaceChange): PlaceInput & { hidden: boolean } {
  return {
    name: change.name ?? current.name,
    type: change.type ?? current.type,
    coordinates: change.coordinates ?? current.coordinates,
    floor: change.floor ?? current.floor,
    description: change.description !== undefined ? change.description : current.description,
    staffOnly: change.staffOnly !== undefined ? change.staffOnly : (current.staffOnly ?? null),
    hidden: change.hidden ?? false,
  }
}

export function parseTrail(v: unknown): { floor: number; points: Coordinates[] } | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const floor = parseFloor(o.floor)
  if (floor == null || !Array.isArray(o.points) || o.points.length < 2 || o.points.length > MAX_TRAIL_POINTS) return null
  const points: Coordinates[] = []
  for (const p of o.points) {
    const c = parseCoordinates(p)
    if (!c) return null
    points.push(c)
  }
  return { floor, points }
}

// A staff-only or closed area as the app sends it: three to MAX_AREA_POINTS
// corners on one floor, no wider than a hospital site.
export function parseArea(v: unknown): { floor: number; polygon: Coordinates[]; kind: "staff" | "closed"; label: string | null } | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const floor = parseFloor(o.floor)
  const kind = o.kind === "staff" || o.kind === "closed" ? o.kind : null
  if (floor == null || !kind || !Array.isArray(o.polygon) || o.polygon.length < 3 || o.polygon.length > MAX_AREA_POINTS) return null
  const polygon: Coordinates[] = []
  for (const p of o.polygon) {
    const c = parseCoordinates(p)
    if (!c) return null
    polygon.push(c)
  }
  const lats = polygon.map((p) => p.lat), lngs = polygon.map((p) => p.lng)
  const spanLat = Math.max(...lats) - Math.min(...lats), spanLng = Math.max(...lngs) - Math.min(...lngs)
  if (spanLat === 0 || spanLng === 0 || spanLat > AREA_MAX_SPAN_DEG || spanLng > AREA_MAX_SPAN_DEG) return null
  return { floor, polygon, kind, label: text(o.label, AREA_LABEL_MAX) || null }
}

// A floor plan image: PNG, JPEG or WebP as a data URL (what Upload plan makes),
// up to PLAN_MAX_BYTES, with bounds a real box on the map.
export function parsePlan(v: unknown): { floor: number; label: string; imageType: string; imageData: string; bounds: [[number, number], [number, number]] } | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const floor = parseFloor(o.floor)
  const m = typeof o.image === "string" ? o.image.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/) : null
  const b = o.bounds
  if (floor == null || !m || !Array.isArray(b) || b.length !== 2) return null
  const corners = b.map((c) => (Array.isArray(c) && c.length === 2 ? parseCoordinates({ lat: c[0], lng: c[1] }) : null))
  if (!corners[0] || !corners[1]) return null
  const [sw, ne] = corners as Coordinates[]
  if (sw.lat === ne.lat || sw.lng === ne.lng) return null
  const bytes = Math.floor((m[2].length * 3) / 4)
  if (bytes > PLAN_MAX_BYTES) return null
  return {
    floor,
    label: text(o.label, 80) || `Floor ${floor}`,
    imageType: m[1],
    imageData: m[2],
    bounds: [
      [sw.lat, sw.lng],
      [ne.lat, ne.lng],
    ],
  }
}
