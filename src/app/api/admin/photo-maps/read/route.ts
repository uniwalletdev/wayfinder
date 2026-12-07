// Read and place (Map photos): reads one photo a visitor sent of a hospital's
// wall map, lines it up with the places already on that hospital's map, and
// keeps what it would add for the reviewer to check and approve
// (src/lib/photo-map-reading.ts). With a floor or usePhoto, records the
// reviewer's say on a photo already read instead: which floor its new places
// go on, and whether it is the better map (its moves and renames are made).
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
// Reading a photo with the vision model can take a minute or more.
export const maxDuration = 300

import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail, failed, body } from "@/lib/backoffice/http"
import { readPhotoMap, setPhotoReadingChoice } from "@/lib/photo-map-reading"

const ID = /^[0-9a-f-]{36}$/i

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "photomaps.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const b = await body(request)
  if (!b) return fail(400, "bad_request")
  const { id, index, floor, usePhoto } = b
  if (typeof id !== "string" || !ID.test(id) || typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > 3) return fail(400, "bad_request")
  try {
    if (floor !== undefined || usePhoto !== undefined) {
      if (floor !== undefined && (typeof floor !== "number" || !Number.isInteger(floor) || floor < -10 || floor > 60)) return fail(400, "bad_request")
      if (usePhoto !== undefined && typeof usePhoto !== "boolean") return fail(400, "bad_request")
      const r = await setPhotoReadingChoice(id, index, { floor: floor as number | undefined, usePhoto: usePhoto as boolean | undefined })
      if ("error" in r) return fail(404, r.error)
      return ok(r)
    }
    const r = await readPhotoMap(id, index)
    if ("error" in r) return fail(r.error === "not_found" || r.error === "no_photo" ? 404 : r.error === "not_configured" ? 503 : 409, r.error)
    await audit(staff, "photomaps.read", id, { photo: index, status: r.reading.status, places: r.reading.places.length, anchors: r.reading.anchors.length })
    return ok(r)
  } catch (err) {
    return failed("read the map photo", err)
  }
}
