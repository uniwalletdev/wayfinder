// Recent and saved places for the map's home sheet, kept in this browser's
// storage only: nothing here is sent anywhere, and clearing the browser's
// data (or "Clear this device" on the privacy page) removes it.

export interface PlaceRef {
  venueId: string
  venueName: string
  // A place inside the venue; absent for the hospital itself.
  waypointId?: string
  name: string
  subtitle?: string
  at: number
}

export const RECENTS_KEY = "wayfinder.recents"
export const SAVED_KEY = "wayfinder.saved"
export const PLACES_EVENT = "wayfinder:places"
const MAX_RECENTS = 10
const MAX_SAVED = 30

export function placeKey(p: Pick<PlaceRef, "venueId" | "waypointId">): string {
  return p.waypointId ? `${p.venueId}#${p.waypointId}` : p.venueId
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

function isPlace(v: unknown): v is PlaceRef {
  if (!v || typeof v !== "object") return false
  const p = v as Record<string, unknown>
  return (
    typeof p.venueId === "string" &&
    typeof p.venueName === "string" &&
    typeof p.name === "string" &&
    typeof p.at === "number" &&
    (p.waypointId === undefined || typeof p.waypointId === "string") &&
    (p.subtitle === undefined || typeof p.subtitle === "string")
  )
}

function read(key: string): PlaceRef[] {
  try {
    const raw = storage()?.getItem(key)
    const list: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter(isPlace) : []
  } catch {
    return []
  }
}

function write(key: string, list: PlaceRef[]) {
  try {
    storage()?.setItem(key, JSON.stringify(list))
  } catch {
    // Storage full or blocked: the sheet just has nothing to show.
  }
  try {
    window.dispatchEvent(new Event(PLACES_EVENT))
  } catch {
    // Not in a browser.
  }
}

function clean(p: Omit<PlaceRef, "at">, at: number): PlaceRef {
  return {
    venueId: p.venueId,
    venueName: p.venueName.slice(0, 160),
    ...(p.waypointId ? { waypointId: p.waypointId } : {}),
    name: p.name.slice(0, 160),
    ...(p.subtitle ? { subtitle: p.subtitle.slice(0, 200) } : {}),
    at,
  }
}

export function loadRecents(): PlaceRef[] {
  return read(RECENTS_KEY).sort((a, b) => b.at - a.at)
}

// Most recent first; opening the same place again moves it to the top.
export function addRecent(p: Omit<PlaceRef, "at">, now = Date.now()) {
  const key = placeKey(p)
  const rest = read(RECENTS_KEY).filter((r) => placeKey(r) !== key)
  write(RECENTS_KEY, [clean(p, now), ...rest].slice(0, MAX_RECENTS))
}

export function removeRecent(key: string) {
  write(RECENTS_KEY, read(RECENTS_KEY).filter((r) => placeKey(r) !== key))
}

export function loadSaved(): PlaceRef[] {
  return read(SAVED_KEY).sort((a, b) => a.at - b.at)
}

export function isSaved(key: string): boolean {
  return read(SAVED_KEY).some((s) => placeKey(s) === key)
}

// Saves the place, or removes it if it is already saved. Returns whether it is
// saved afterwards.
export function toggleSaved(p: Omit<PlaceRef, "at">, now = Date.now()): boolean {
  const key = placeKey(p)
  const list = read(SAVED_KEY)
  if (list.some((s) => placeKey(s) === key)) {
    write(SAVED_KEY, list.filter((s) => placeKey(s) !== key))
    return false
  }
  write(SAVED_KEY, [...list, clean(p, now)].slice(-MAX_SAVED))
  return true
}

// For "Clear this device" on the privacy page.
export function clearPlacesMemory() {
  try {
    storage()?.removeItem(RECENTS_KEY)
    storage()?.removeItem(SAVED_KEY)
  } catch {
    // Nothing to clear.
  }
}
