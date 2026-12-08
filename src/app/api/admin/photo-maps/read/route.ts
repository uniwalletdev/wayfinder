// Read and place (Map photos): reads one photo a visitor sent of a hospital's
// wall map, lines it up with the places already on that hospital's map, and
// keeps what it would add for the reviewer to check and approve
// (src/lib/photo-map-reading.ts). With corners, places a photo already read
// by hand where the reviewer put it on the street map (a hospital with no map
// to line it up with). With a floor, usePhoto, drop or restore, records the
// reviewer's say on a photo already read instead: which floor its new places
// go on, whether it is the better map (its moves and renames are made), and
// which new places are left out. A photo read before is lined up again from
// what was read, without the AI; fresh reads it again.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
// Reading a photo with the vision model can take a minute or more.
export const maxDuration = 300

import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail, failed, body } from "@/lib/backoffice/http"
import { readPhotoMap, setPhotoReadingChoice, placePhotoByHand } from "@/lib/photo-map-reading"

const ID = /^[0-9a-f-]{36}$/i

const point = (v: unknown): { lat: number; lng: number } | null => {
  const o = v as { lat?: unknown; lng?: unknown } | null
  return o && typeof o.lat === "number" && typeof o.lng === "number" && Math.abs(o.lat) <= 90 && Math.abs(o.lng) <= 180 ? { lat: o.lat, lng: o.lng } : null
}
const name = (v: unknown) => (typeof v === "string" && v.trim() && v.length <= 200 ? v : undefined)

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "photomaps.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const b = await body(request)
  if (!b) return fail(400, "bad_request")
  const { id, index, floor, usePhoto, corners, drop, restore, fresh } = b
  if (typeof id !== "string" || !ID.test(id) || typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > 3) return fail(400, "bad_request")
  if (floor !== undefined && (typeof floor !== "number" || !Number.isInteger(floor) || floor < -10 || floor > 60)) return fail(400, "bad_request")
  try {
    if (corners !== undefined) {
      const c = corners as { topLeft?: unknown; bottomRight?: unknown } | null
      const topLeft = point(c?.topLeft)
      const bottomRight = point(c?.bottomRight)
      if (!topLeft || !bottomRight) return fail(400, "bad_request")
      const r = await placePhotoByHand(id, index, { topLeft, bottomRight }, typeof floor === "number" ? floor : 0)
      if ("error" in r) return fail(r.error === "not_found" ? 404 : 409, r.error)
      await audit(staff, "photomaps.place", id, { photo: index, places: r.reading.places.length, byHand: true })
      return ok(r)
    }
    if (floor !== undefined || usePhoto !== undefined || drop !== undefined || restore !== undefined) {
      if (usePhoto !== undefined && typeof usePhoto !== "boolean") return fail(400, "bad_request")
      if ((drop !== undefined && !name(drop)) || (restore !== undefined && !name(restore))) return fail(400, "bad_request")
      const r = await setPhotoReadingChoice(id, index, { floor: floor as number | undefined, usePhoto: usePhoto as boolean | undefined, drop: name(drop), restore: name(restore) })
      if ("error" in r) return fail(404, r.error)
      return ok(r)
    }
    const r = await readPhotoMap(id, index, fresh === true)
    if ("error" in r) {
      if (r.error === "read_failed") return fail(502, r.error, { reason: r.reason })
      return fail(r.error === "not_found" || r.error === "no_photo" ? 404 : r.error === "not_configured" ? 503 : 409, r.error)
    }
    await audit(staff, "photomaps.read", id, { photo: index, status: r.reading.status, places: r.reading.places.length, anchors: r.reading.anchors.length, fresh: fresh === true })
    return ok(r)
  } catch (err) {
    return failed("read the map photo", err)
  }
}
