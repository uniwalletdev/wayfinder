// "Snap a sign": the visitor photographs the sign nearest to them, the server
// reads the place names on it (/api/read-sign), and the best match on this
// hospital's map becomes where they are (src/components/WayfinderApp.tsx).
import { apiUrl } from "./app-shell"
import { shrink } from "./photo-map-client"
import { rankWaypoints, scoreWaypoint } from "./search"
import { WAYPOINT_TYPE_LABELS } from "./waypoint-meta"
import type { Waypoint } from "./types"

export type SignResult =
  | { ok: true; place: Waypoint; read: string }
  | { ok: false; error: "unreadable" | "not_on_map" | "offline" | "unavailable"; read?: string }

export async function readSignPhoto(dataUrl: string, venueName: string, waypoints: Waypoint[]): Promise<SignResult> {
  let names: string[]
  try {
    // Signs are big type: a smaller photo reads as well and sends faster.
    const image = await shrink(dataUrl, 1600)
    const res = await fetch(apiUrl("/api/read-sign"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageData: image, venueName }),
    })
    if (!res.ok) return { ok: false, error: "unavailable" }
    const body = (await res.json()) as { names?: unknown }
    names = Array.isArray(body.names) ? body.names.filter((n): n is string => typeof n === "string") : []
  } catch {
    return { ok: false, error: "offline" }
  }
  if (!names.length) return { ok: false, error: "unreadable" }
  const place = matchSign(names, waypoints, venueName)
  return place ? { ok: true, place, read: names[0] } : { ok: false, error: "not_on_map", read: names[0] }
}

// The place on the map a sign names. Earlier names on the sign are more
// specific (the reader is asked for them first), so they count a little more;
// a weak letters-in-order likeness is no match.
const MIN_SCORE = 380
export function matchSign(names: string[], waypoints: Waypoint[], venueName?: string): Waypoint | null {
  const label = (w: Waypoint) => WAYPOINT_TYPE_LABELS[w.type]
  let best: { w: Waypoint; score: number } | null = null
  names.slice(0, 6).forEach((name, i) => {
    const top = rankWaypoints(name, waypoints, label, venueName)[0]
    if (!top) return
    const score = scoreWaypoint(name, top.name, top.description, label(top), { places: true, venueName }) * (1 - i * 0.05)
    if (score >= MIN_SCORE * (1 - i * 0.05) && (!best || score > best.score)) best = { w: top, score }
  })
  return best ? (best as { w: Waypoint }).w : null
}
