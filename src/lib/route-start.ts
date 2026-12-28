// Where a route starts, and why.
//
// The everyday start is the walker's live position. When there is none —
// location off, or no fix yet — the app used to start quietly from the centre
// of the site and still call it "Your location", so every walk looked a minute
// long and nobody could tell where it began. The start is now said out loud:
// the main entrance when the venue has one, else the centre of the site, each
// labelled as what it is, and the walker can pick any mapped place instead.
import { Coordinates, Waypoint } from "./types"

export type RouteStartKind = "chosen" | "live" | "arrived" | "entrance" | "centre"

export interface RouteStart {
  kind: RouteStartKind
  coordinates: Coordinates
  floor: number
  // The place the start is, when it is one (chosen, or the entrance standing
  // in); null for a live position or the centre of the site.
  waypoint: Waypoint | null
  // What the From row says.
  label: string
  // Why a stand-in is standing in: "location is off", "finding your location".
  note?: string
  // A guess, not a known position: the card asks "Where are you now?".
  uncertain?: boolean
}

export type LocationStatus = "requesting" | "active" | "denied"

const MAIN = /\bmain\b/i
const NOT_PUBLIC = /ambulance|emergency|staff|goods|delivery|service|fire|private/i

// The venue's main entrance: an entrance named "Main Entrance" (or with "main"
// in it), else any public entrance, else any entrance at all — never an
// ambulance, staff or goods door while a public one exists. Ties go to the
// venue's opening floor, then to list order, so the answer is stable.
export function mainEntrance(waypoints: Waypoint[], openingFloor?: number): Waypoint | null {
  const doors = waypoints.filter((w) => w.type === "exit")
  if (!doors.length) return null
  const tier = (w: Waypoint) => (NOT_PUBLIC.test(w.name) ? 2 : MAIN.test(w.name) ? 0 : 1)
  const offOpening = (w: Waypoint) => (openingFloor !== undefined && w.floor !== openingFloor ? 1 : 0)
  return doors.slice().sort((a, b) => tier(a) - tier(b) || offOpening(a) - offOpening(b) || doors.indexOf(a) - doors.indexOf(b))[0]
}

export function resolveRouteStart(input: {
  // A place the walker picked to start from; null for the default.
  origin: Waypoint | null
  // The walker's position when there is one: a GPS fix, or the demo or poster anchor.
  position: Coordinates | null
  // Its accuracy in metres (0 for the demo position, 1 for a scanned poster).
  // Missing counts as good enough, as before.
  positionAccuracy?: number
  location: LocationStatus
  currentFloor: number
  waypoints: Waypoint[]
  venueCenter: Coordinates
  venueName: string
  openingFloor: number
  // The entrance the walker came in by, read from their last good GPS fix
  // before going indoors (arrivalEntrance below), when known.
  arrivedBy?: Waypoint | null
}): RouteStart {
  const { origin, position } = input
  if (origin) return { kind: "chosen", coordinates: origin.coordinates, floor: origin.floor, waypoint: origin, label: origin.name }
  // Indoors, phone GPS is often 20 to 100 m out and knows no floor: a fix that
  // rough at the hospital is no starting point, however confidently it is
  // labelled. It still counts away from the site (planning from home).
  const rough =
    !!position && (input.positionAccuracy ?? 0) > INDOOR_TRUST_M && metres(position, input.venueCenter) < ON_SITE_M
  if (position && !rough) return { kind: "live", coordinates: position, floor: input.currentFloor, waypoint: null, label: "Your location" }
  const came = input.arrivedBy
  if (came) return { kind: "arrived", coordinates: came.coordinates, floor: came.floor, waypoint: came, label: came.name, note: "you came in here", uncertain: true }
  const note = rough ? "location is rough indoors" : input.location === "requesting" ? "finding your location" : "location is off"
  const door = mainEntrance(input.waypoints, input.openingFloor)
  if (door) return { kind: "entrance", coordinates: door.coordinates, floor: door.floor, waypoint: door, label: door.name, note, uncertain: true }
  return { kind: "centre", coordinates: input.venueCenter, floor: input.currentFloor, waypoint: null, label: `Centre of ${input.venueName}`, note, uncertain: true }
}

// A live fix this accurate is a starting point indoors; rougher ones are not.
export const INDOOR_TRUST_M = 20
// Within this of the site's centre, the walker counts as at the hospital.
const ON_SITE_M = 400

function metres(a: Coordinates, b: Coordinates): number {
  const k = Math.PI / 180
  const x = (b.lng - a.lng) * k * Math.cos(((a.lat + b.lat) / 2) * k)
  const y = (b.lat - a.lat) * k
  return Math.hypot(x, y) * 6371000
}

// ---- Guessing where someone is inside --------------------------------------

export interface TimedFix {
  lat: number
  lng: number
  accuracy: number
  at: number
}

// Outside, GPS is good to a few metres; it goes rough the moment someone walks
// in. So the last good fix before it did says which door they used: the
// public entrance within ARRIVAL_DOOR_M of it, if that fix is recent and the
// one since is rough (they are inside). Null when that cannot be told.
export const GOOD_FIX_M = 18
const ARRIVAL_DOOR_M = 45
const ARRIVAL_WINDOW_MS = 30 * 60 * 1000

export function arrivalEntrance(lastGood: TimedFix | null, latest: TimedFix | null, waypoints: Waypoint[], now: number): Waypoint | null {
  if (!lastGood || !latest || lastGood.accuracy > GOOD_FIX_M) return null
  if (latest.accuracy <= INDOOR_TRUST_M) return null
  if (now - lastGood.at > ARRIVAL_WINDOW_MS) return null
  const doors = waypoints.filter((w) => w.type === "exit" && !NOT_PUBLIC.test(w.name))
  let best: Waypoint | null = null
  let bestD = ARRIVAL_DOOR_M
  for (const d of doors) {
    const m = metres(lastGood, d.coordinates)
    if (m <= bestD) {
      best = d
      bestD = m
    }
  }
  return best
}

// What someone unsure of their position is offered to tap: named places
// around where they roughly are (a rough fix, or the guessed start), the kind
// a visitor can see and recognise. Lifts, stairs and toilets are left out:
// every floor has one. One of each name.
// Places visitors never see: no use as "I'm here".
const BACK_OF_HOUSE = /loading|laundry|plant|store|stores|mortuary|kitchen|waste|workshop|boiler|substation|switch ?room|server|estates|\bmess\b|on[- ]call/i
const RECOGNISABLE: Waypoint["type"][] = ["exit", "reception", "canteen", "pharmacy", "ward", "department", "other"]

export function nearbyStarts(around: Coordinates, floor: number | null, waypoints: Waypoint[], limit = 5): Waypoint[] {
  const seen = new Set<string>()
  return waypoints
    .filter((w) => RECOGNISABLE.includes(w.type) && !NOT_PUBLIC.test(w.name) && !BACK_OF_HOUSE.test(w.name) && !w.id.startsWith("geo-"))
    .map((w) => ({ w, d: metres(around, w.coordinates) + (floor !== null && w.floor !== floor ? 40 : 0) }))
    .sort((a, b) => a.d - b.d)
    .filter(({ w }) => {
      const k = w.name.toLowerCase()
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .slice(0, limit)
    .map(({ w }) => w)
}

// What a figure the app does not know shows as.
export const UNKNOWN = "—"

// The walk time as the card shows it: "~" when any leg of the route is a
// straight line through unmapped space, so a guess reads as a guess, and a
// dash when there is no journey to time (a route of no length starts where it
// ends, which means the start is not really known): never a made-up "1 min".
export function formatMinutes(route: { estimatedMinutes: number; approximate?: boolean; totalDistance?: number }): string {
  if (route.totalDistance !== undefined && route.totalDistance <= 0) return UNKNOWN
  const m = route.estimatedMinutes
  // An hour or more reads in hours ("2 h 15 min"), not "135 min".
  const time = m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`
  return `${route.approximate ? "~" : ""}${time}`
}

// Whether a route's start is where the walker really is, for a journey that
// leaves the building (an address, or directions to a hospital): a place they
// picked, or a live fix. The entrance or site centre standing in for an
// unknown position, and the demo position on site, are not: a journey from
// there to the hospital is no journey at all.
export function startIsReal(start: Pick<RouteStart, "kind">, positionAccuracy: number): boolean {
  // "arrived" is a guess at the door used: a place, but not where the walker is now.
  return start.kind === "chosen" || (start.kind === "live" && positionAccuracy > 0)
}
