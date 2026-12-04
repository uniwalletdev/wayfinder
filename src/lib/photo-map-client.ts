import { Capacitor } from "@capacitor/core"
import { apiUrl } from "./app-shell"
import type { FloorPlan, SurveyTrail, Waypoint } from "./types"

// Sends a visitor's map made from a photo of a hospital's wall map to
// Findway's staff for approval (src/app/api/photo-maps). Their own copy is
// already on their phone; this is for everyone else, once approved.

export type PhotoMapResult = { ok: true } | { ok: false; error: "offline" | "rate_limited" | "unavailable" | "too_large" | "failed" }

// A plan image small enough to send (the server takes up to 5 MB): a JPEG
// at most 2400 px on its longer side. Unchanged when it cannot be redrawn.
async function shrink(dataUrl: string): Promise<string> {
  try {
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    const scale = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight))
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
  if (res.ok) return { ok: true }
  if (res.status === 429) return { ok: false, error: "rate_limited" }
  if (res.status === 413) return { ok: false, error: "too_large" }
  if (res.status === 503) return { ok: false, error: "unavailable" }
  return { ok: false, error: "failed" }
}

// "Send us a photo of the hospital's map": the photos as they are, at most
// four, for Findway's staff to build the map from. Nothing is read or lined
// up on the phone, and nothing changes on it: a visitor helps with one tap.
export async function sendMapPhotos(venue: { id: string; name: string }, files: File[]): Promise<PhotoMapResult> {
  const read = (f: File) =>
    new Promise<string>((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result))
      r.onerror = () => reject(r.error)
      r.readAsDataURL(f)
    })
  let photos: string[]
  try {
    photos = await Promise.all(files.filter((f) => f.type.startsWith("image/")).slice(0, 4).map(async (f) => shrink(await read(f))))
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
      body: JSON.stringify({ venueId: venue.id, venueName: venue.name, source: p === "ios" || p === "android" ? p : "web", photos }),
    })
  } catch {
    return { ok: false, error: "offline" }
  }
  if (res.ok) return { ok: true }
  if (res.status === 429) return { ok: false, error: "rate_limited" }
  if (res.status === 413) return { ok: false, error: "too_large" }
  if (res.status === 503) return { ok: false, error: "unavailable" }
  return { ok: false, error: "failed" }
}
