// "Continue to Kangaroo Ward": the trip someone planned before leaving home.
//
// Picking a ward while far from the hospital, then handing the journey to
// Apple or Google Maps, used to lose it: on arrival nothing pointed back to
// Findway, and the ward had to be searched for again. The place is remembered
// on this device for half a day, and Findway offers it on the next visit
// until it is used or dismissed.

export interface SavedTrip {
  venueId: string
  venueName: string
  placeId: string
  placeName: string
  savedAt: number
}

export const TRIP_KEY = "wayfinder.trip"
export const TRIP_TTL_MS = 12 * 60 * 60 * 1000

const text = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max

// A stored trip, or null when there is none, it is malformed or out of date.
export function parseTrip(raw: string | null, now: number): SavedTrip | null {
  if (!raw) return null
  try {
    const t = JSON.parse(raw) as Partial<SavedTrip>
    if (!text(t.venueId) || !text(t.venueName) || !text(t.placeId) || !text(t.placeName)) return null
    if (typeof t.savedAt !== "number" || now - t.savedAt > TRIP_TTL_MS || t.savedAt > now + 60_000) return null
    return { venueId: t.venueId, venueName: t.venueName, placeId: t.placeId, placeName: t.placeName, savedAt: t.savedAt }
  } catch {
    return null
  }
}

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

export function readTrip(now = Date.now()): SavedTrip | null {
  try {
    return parseTrip(store()?.getItem(TRIP_KEY) ?? null, now)
  } catch {
    return null
  }
}

export function saveTrip(trip: Omit<SavedTrip, "savedAt">, now = Date.now()): void {
  try {
    store()?.setItem(TRIP_KEY, JSON.stringify({ ...trip, savedAt: now }))
  } catch {
    // Private mode or storage full: the trip is simply not remembered.
  }
}

export function clearTrip(): void {
  try {
    store()?.removeItem(TRIP_KEY)
  } catch {
    // Nothing to clear.
  }
}
