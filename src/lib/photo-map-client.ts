import { Capacitor } from "@capacitor/core"
import { apiUrl } from "./app-shell"
import { gpsFromJpeg } from "./photo-exif"
import type { FloorPlan, SurveyTrail, Waypoint } from "./types"
import type { PhotoMapStatus } from "./photo-map-input"

// Sends a visitor's map made from a photo of a hospital's wall map to
// Findway's staff for approval (src/app/api/photo-maps). Their own copy is
// already on their phone; this is for everyone else, once approved.

export type PhotoMapResult = { ok: true } | { ok: false; error: "offline" | "rate_limited" | "unavailable" | "too_large" | "failed" }

// A plan image small enough to send (the server takes up to 5 MB): a JPEG
// at most 2400 px on its longer side. Unchanged when it cannot be redrawn.
export async function shrink(dataUrl: string, maxSide = 2400): Promise<string> {
  try {
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    const ctx = canvas.getContext("2d")
    if (!ctx) return dataUrl
    ctx.fillStyle = "#fff"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL("image/jpeg", 0.82)
  } catch {
    return dataUrl
  }
}

export async function sendPhotoMap(
  venue: { id: string; name: string },
  result: { floorPlans: FloorPlan[]; waypoints: Waypoint[]; trails: SurveyTrail[] }
): Promise<PhotoMapResult> {
  const p = Capacitor.getPlatform()
  const body = {
    venueId: venue.id,
    venueName: venue.name,
    source: p === "ios" || p === "android" ? p : "web",
    plans: await Promise.all(
      result.floorPlans
        .filter((f) => f.imageUrl.startsWith("data:image/"))
        .slice(0, 4)
        .map(async (f) => ({ floor: f.floor, label: f.label, image: await shrink(f.imageUrl), bounds: f.bounds }))
    ),
    places: result.waypoints.map((w) => ({ name: w.name, type: w.type, coordinates: w.coordinates, floor: w.floor, description: w.description ?? null })),
    trails: result.trails.map((t) => ({ floor: t.floor, points: t.points })),
  }
  let res: Response
  try {
    res = await fetch(apiUrl("/api/photo-maps"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  } catch {
    return { ok: false, error: "offline" }
  }
  if (res.ok) {
    await remember(res, venue)
    return { ok: true }
  }
  if (res.status === 429) return { ok: false, error: "rate_limited" }
  if (res.status === 413) return { ok: false, error: "too_large" }
  if (res.status === 503) return { ok: false, error: "unavailable" }
  return { ok: false, error: "failed" }
}

// "Send us a photo of the hospital's map": the photos as they are, at most
// four, for Findway's staff to build the map from. Nothing is read or lined
// up on the phone, and nothing changes on it: a visitor helps with one tap.
// With each photo goes where it was taken, which is most likely where the wall
// map says "You are here": the location saved in the photo if it has one,
// else `here`, where the phone was a moment ago (only if Findway already has
// the phone's location; it never asks for it to send a photo).
export async function sendMapPhotos(
  venue: { id: string; name: string },
  files: File[],
  here?: { lat: number; lng: number; accuracy: number } | null
): Promise<PhotoMapResult> {
  const read = (f: File) =>
    new Promise<string>((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result))
      r.onerror = () => reject(r.error)
      r.readAsDataURL(f)
    })
  // Read before shrinking, which drops it.
  const takenAtOf = async (f: File) => {
    if (f.type !== "image/jpeg") return null
    try {
      return gpsFromJpeg(new Uint8Array(await f.slice(0, 256 * 1024).arrayBuffer()))
    } catch {
      return null
    }
  }
  let photos: string[]
  let takenAt: ({ lat: number; lng: number } | null)[]
  try {
    const chosen = files.filter((f) => f.type.startsWith("image/")).slice(0, 4)
    takenAt = await Promise.all(chosen.map(takenAtOf))
    photos = await Promise.all(chosen.map(async (f) => shrink(await read(f))))
  } catch {
    return { ok: false, error: "failed" }
  }
  if (!photos.length) return { ok: false, error: "failed" }
  const p = Capacitor.getPlatform()
  let res: Response
  try {
    res = await fetch(apiUrl("/api/photo-maps"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId: venue.id, venueName: venue.name, source: p === "ios" || p === "android" ? p : "web", photos, takenAt, here: here ?? null }),
    })
  } catch {
    return { ok: false, error: "offline" }
  }
  if (res.ok) {
    await remember(res, venue)
    return { ok: true }
  }
  if (res.status === 429) return { ok: false, error: "rate_limited" }
  if (res.status === 413) return { ok: false, error: "too_large" }
  if (res.status === 503) return { ok: false, error: "unavailable" }
  return { ok: false, error: "failed" }
}

// ── Telling the sender ─────────────────────────────────────────────────────
// A visitor who sends a photo has no account, so Findway cannot write to them.
// Instead the phone keeps the id the server gave the photo (random, known only
// to this phone) and asks now and then whether it is on the map yet
// (GET /api/photo-maps). When it is, the app says so and thanks them.

const SENT_KEY = "wayfinder.sentPhotos"
const CHECKED_KEY = "wayfinder.sentPhotosChecked"
// Submissions waiting longer than this are given up on (the server keeps an
// undecided one 180 days).
const KEEP_MS = 180 * 24 * 60 * 60 * 1000
const CHECK_EVERY_MS = 20 * 60 * 1000
// Opening the app always asks (the likeliest moment to be back after the
// photo was approved), unless it was asked within this.
const CHECK_ON_OPEN_MS = 60 * 1000

interface SentPhoto {
  id: string
  venueId: string
  venueName: string
  sentAt: number
}

function readSent(): SentPhoto[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(SENT_KEY) ?? "[]")
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === "string" && typeof x.sentAt === "number") : []
  } catch {
    return []
  }
}

function writeSent(list: SentPhoto[]) {
  try {
    if (list.length) window.localStorage.setItem(SENT_KEY, JSON.stringify(list.slice(-10)))
    else window.localStorage.removeItem(SENT_KEY)
  } catch {
    // Storage blocked (a private window): the photo is still sent; the sender
    // just is not told when it is on the map.
  }
}

async function remember(res: Response, venue: { id: string; name: string }) {
  const body = (await res.json().catch(() => null)) as { id?: unknown } | null
  if (typeof body?.id !== "string") return
  writeSent([...readSent(), { id: body.id, venueId: venue.id, venueName: venue.name, sentAt: Date.now() }])
}

// The photos this phone sent that are now on the map (or accepted), each
// returned once: they are forgotten as they are reported. Asks the server when
// the app opens, then at most every 20 minutes as it comes back to the front,
// and not at all when nothing was sent.
export async function checkSentPhotos(opening = false): Promise<PhotoMapStatus[]> {
  if (typeof window === "undefined") return []
  const now = Date.now()
  const sent = readSent().filter((s) => now - s.sentAt < KEEP_MS)
  if (!sent.length) {
    writeSent([])
    return []
  }
  try {
    const last = Number(window.localStorage.getItem(CHECKED_KEY) ?? 0)
    if (now - last < (opening ? CHECK_ON_OPEN_MS : CHECK_EVERY_MS)) return []
    window.localStorage.setItem(CHECKED_KEY, String(now))
  } catch {
    return []
  }
  let photos: PhotoMapStatus[]
  try {
    const res = await fetch(apiUrl(`/api/photo-maps?ids=${sent.map((s) => s.id).join(",")}`), { cache: "no-store" })
    if (!res.ok) return []
    const body = (await res.json()) as { photos?: PhotoMapStatus[] }
    photos = Array.isArray(body.photos) ? body.photos : []
  } catch {
    return []
  }
  const byId = new Map(photos.map((p) => [p.id, p]))
  // Decided ones are done with; a rejected one is let go quietly.
  writeSent(sent.filter((s) => byId.get(s.id)?.status === "pending" || (!byId.has(s.id) && now - s.sentAt < 7 * 24 * 60 * 60 * 1000)))
  return photos.filter((p) => p.status === "approved")
}
