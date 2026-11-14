import type { Coordinates, Waypoint, WaypointType } from "./types"
import { distanceMeters } from "./routing"
import { getDeviceId } from "./device-id"
import { apiUrl } from "./app-shell"

// The evidence the map learns from, beyond walked trails (use-trail-recorder.ts):
//
//   off_route  someone left the route: where they left it and which way it was
//              going, so a corridor routed people keep turning away from can be
//              found. Sent on its own when the app re-routes, and with a reason
//              when someone taps "Can't go this way" (reported).
//   arrival    where someone stopped when they reached a public place (a
//              reception, a toilet, an entrance), so a pin drawn in the wrong
//              spot can be found.
//
// Every signal says who it is from, "visitor" or "staff" (the "I work here"
// setting), so the map learns what works for visitors apart from what works
// for staff.
//
// Data protection (docs/location-data-and-gdpr.md): a route's end is a health
// inference about whoever walked it. So the destination never leaves the
// phone: nothing within DESTINATION_BLUR_M of it is sent, and arrivals are only
// ever sent for places that say nothing about anyone's health. The server
// rounds every position to about a metre and applies the same rules again
// (parseOffRoute, parseArrival).

export type Audience = "visitor" | "staff"
export const DESTINATION_BLUR_M = 25
export const COORD_DECIMALS = 5
// How far along the route "which way it was going" is read.
export const AHEAD_M = 12
export const BLOCK_REASONS = ["staff", "locked", "closed", "other"] as const
export type BlockReason = (typeof BLOCK_REASONS)[number]
// Arrivals are only recorded at places whose visit reveals nothing personal.
export const ARRIVAL_TYPES: readonly WaypointType[] = ["exit", "reception", "canteen", "toilet", "lift", "stairs"]
// Further than this from the pin is not arriving at it.
export const ARRIVAL_MAX_M = 60

export interface OffRoutePayload {
  audience: Audience
  // Where they are now, and the last point they were on the route.
  at: Coordinates
  leftAt?: Coordinates
  // A point on the route AHEAD_M beyond where they left it: the way they did
  // not go.
  ahead?: Coordinates
  reason?: BlockReason
  reported?: boolean
}

export interface ArrivalPayload {
  audience: Audience
  waypointId: string
  type: WaypointType
  pin: Coordinates
  at: Coordinates
}

const round = (n: number) => Number(n.toFixed(COORD_DECIMALS))
const roundPoint = (p: Coordinates): Coordinates => ({ lat: round(p.lat), lng: round(p.lng) })

// The point `metres` further along `geometry` from where `from` is nearest to
// it, or null past its end.
export function pointAlong(geometry: Coordinates[], from: Coordinates, metres: number): Coordinates | null {
  if (geometry.length < 2) return null
  // The segment `from` is nearest to, and how far along it.
  let best = { i: 0, t: 0, d: Infinity }
  for (let i = 0; i + 1 < geometry.length; i++) {
    const a = geometry[i], b = geometry[i + 1]
    const mPerLng = 111320 * Math.cos((a.lat * Math.PI) / 180)
    const bx = (b.lng - a.lng) * mPerLng, by = (b.lat - a.lat) * 111320
    const px = (from.lng - a.lng) * mPerLng, py = (from.lat - a.lat) * 111320
    const len2 = bx * bx + by * by
    const t = len2 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0
    const d = Math.hypot(px - t * bx, py - t * by)
    if (d < best.d) best = { i, t, d }
  }
  let left = metres
  for (let i = best.i; i + 1 < geometry.length; i++) {
    const a = geometry[i], b = geometry[i + 1]
    const t0 = i === best.i ? best.t : 0
    const segLen = distanceMeters(a, b)
    const rest = segLen * (1 - t0)
    if (rest >= left) {
      const t = t0 + (segLen ? left / segLen : 0)
      return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }
    }
    left -= rest
  }
  return null
}

// What to send when someone leaves the route, or null when it would say
// where they were going.
export function offRouteSignal(o: {
  geometry: Coordinates[]
  destination: Coordinates
  at: Coordinates
  leftAt?: Coordinates | null
  audience: Audience
  reason?: BlockReason
  reported?: boolean
}): OffRoutePayload | null {
  const nearDest = (p: Coordinates) => distanceMeters(p, o.destination) <= DESTINATION_BLUR_M
  if (nearDest(o.at) || (o.leftAt && nearDest(o.leftAt))) return null
  const from = o.leftAt ?? o.at
  const ahead = pointAlong(o.geometry, from, AHEAD_M)
  return {
    audience: o.audience,
    at: roundPoint(o.at),
    ...(o.leftAt ? { leftAt: roundPoint(o.leftAt) } : {}),
    ...(ahead && !nearDest(ahead) ? { ahead: roundPoint(ahead) } : {}),
    ...(o.reason ? { reason: o.reason } : {}),
    ...(o.reported ? { reported: true } : {}),
  }
}

// What to send on arriving, or null for a place whose visit is personal.
export function arrivalSignal(destination: Waypoint, at: Coordinates, audience: Audience): ArrivalPayload | null {
  if (!ARRIVAL_TYPES.includes(destination.type)) return null
  if (distanceMeters(at, destination.coordinates) > ARRIVAL_MAX_M) return null
  return { audience, waypointId: destination.id, type: destination.type, pin: roundPoint(destination.coordinates), at: roundPoint(at) }
}

// ---- checked again on the server --------------------------------------------

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)

export function parsePoint(v: unknown): Coordinates | null {
  const o = v as { lat?: unknown; lng?: unknown } | null
  if (!o || !isNum(o.lat) || !isNum(o.lng) || Math.abs(o.lat) > 90 || Math.abs(o.lng) > 180) return null
  return roundPoint({ lat: o.lat, lng: o.lng })
}

export function parseAudience(v: unknown): Audience {
  return v === "staff" ? "staff" : "visitor"
}

export function parseOffRoute(v: unknown): OffRoutePayload | null {
  const o = (v ?? {}) as Record<string, unknown>
  const at = parsePoint(o.at)
  if (!at) return null
  const leftAt = o.leftAt === undefined ? null : parsePoint(o.leftAt)
  const ahead = o.ahead === undefined ? null : parsePoint(o.ahead)
  if ((o.leftAt !== undefined && !leftAt) || (o.ahead !== undefined && !ahead)) return null
  // A signal spread over hundreds of metres is not someone leaving a corridor.
  if ((leftAt && distanceMeters(at, leftAt) > 200) || (ahead && distanceMeters(leftAt ?? at, ahead) > 60)) return null
  const reason = (BLOCK_REASONS as readonly unknown[]).includes(o.reason) ? (o.reason as BlockReason) : undefined
  return {
    audience: parseAudience(o.audience),
    at,
    ...(leftAt ? { leftAt } : {}),
    ...(ahead ? { ahead } : {}),
    ...(reason ? { reason } : {}),
    ...(o.reported === true ? { reported: true } : {}),
  }
}

export function parseArrival(v: unknown): ArrivalPayload | null {
  const o = (v ?? {}) as Record<string, unknown>
  const pin = parsePoint(o.pin), at = parsePoint(o.at)
  const waypointId = typeof o.waypointId === "string" ? o.waypointId.trim().slice(0, 120) : ""
  if (!pin || !at || !waypointId) return null
  if (!ARRIVAL_TYPES.includes(o.type as WaypointType)) return null
  if (distanceMeters(pin, at) > ARRIVAL_MAX_M) return null
  return { audience: parseAudience(o.audience), waypointId, type: o.type as WaypointType, pin, at }
}

// ---- sending ----------------------------------------------------------------

// Fire and forget, like the trail recorder: the map improving is a byproduct
// of someone navigating, never something they wait on.
export function postSignal(venueId: string, kind: "off_route" | "arrival", floor: number, payload: OffRoutePayload | ArrivalPayload): void {
  const deviceId = getDeviceId()
  if (!venueId || !deviceId) return
  void fetch(apiUrl("/api/signals"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ venueId, deviceId, kind, floor, ...payload }),
    keepalive: true,
  }).catch(() => {})
}
