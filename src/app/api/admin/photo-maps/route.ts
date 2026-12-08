// Map photos: maps visitors made from a photo of a hospital's wall map, for
// Findway's staff to approve (added to the hospital's map for everyone) or
// reject (src/lib/photo-maps.ts).
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail, failed, body } from "@/lib/backoffice/http"
import { decidePhotoMap, photoMapQueue, reopenPhotoMap, takeOffPhotoMap } from "@/lib/photo-maps"

const ID = /^[0-9a-f-]{36}$/i

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "photomaps.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  try {
    return ok(await photoMapQueue())
  } catch (err) {
    return failed("read the map photos", err)
  }
}

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "photomaps.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const b = await body(request)
  if (!b) return fail(400, "bad_request")
  const { id, decision } = b
  if (b.takeOff === true && typeof id === "string" && ID.test(id)) {
    try {
      const r = await takeOffPhotoMap(id, staff.email ?? staff.userId)
      if ("error" in r) return fail(r.error === "not_found" ? 404 : 409, r.error)
      await audit(staff, "photomaps.takeoff", r.venueId, { photoMap: id })
      return ok(r)
    } catch (err) {
      return failed("take a photo map off the map", err)
    }
  }
  if (b.reopen === true && typeof id === "string" && ID.test(id)) {
    try {
      const r = await reopenPhotoMap(id)
      if ("error" in r) return fail(r.error === "not_found" ? 404 : 409, r.error)
      await audit(staff, "photomaps.reopen", r.venueId, { photoMap: id })
      return ok(r)
    } catch (err) {
      return failed("reopen a map photo", err)
    }
  }
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 300) || null : null
  if (typeof id !== "string" || !ID.test(id) || (decision !== "approved" && decision !== "rejected")) return fail(400, "bad_request")
  try {
    const r = await decidePhotoMap(id, decision, staff.email ?? staff.userId, note)
    if ("error" in r) return fail(r.error === "not_found" ? 404 : 409, r.error)
    await audit(staff, `photomaps.${decision}`, r.venueId, { photoMap: id, places: r.places, updated: r.updated, plans: r.plans, trails: r.trails })
    return ok(r)
  } catch (err) {
    return failed("record a map photo decision", err)
  }
}
