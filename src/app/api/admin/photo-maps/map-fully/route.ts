// "Map it fully" in Map photos: Claude builds the hospital's map from the
// photo in a GitHub workflow, then an admin puts it live or throws it away
// (src/lib/backoffice/full-map.ts).
//   GET ?ids=<id>,<id>  where each photo map's mapping has got to
//   POST { id, action: "start" | "live" | "discard" }
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail, failed, body } from "@/lib/backoffice/http"
import { can } from "@/lib/backoffice/roles"
import { canDispatch } from "@/lib/backoffice/pipeline"
import { FULL_MAP_BUDGET_USD, decideFullMap, fullMapDispatchFailure, fullMapJobs, startFullMap } from "@/lib/backoffice/full-map"
import { PHOTO_MAP_ID } from "@/lib/full-map"
import { photoMapPhotoCount } from "@/lib/photo-maps"

export async function GET(request: Request) {
  const { staff, response } = await requireStaff(request, "photomaps.view")
  if (response) return response
  const ids = (new URL(request.url).searchParams.get("ids") ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => PHOTO_MAP_ID.test(s))
    .slice(0, 100)
  try {
    const { jobs, error } = await fullMapJobs(ids)
    return ok({ configured: canDispatch(), canMap: can(staff.role, "photomaps.map"), budgetUsd: FULL_MAP_BUDGET_USD, jobs, error: error ?? null })
  } catch (err) {
    return failed("read the full mappings", err)
  }
}

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "photomaps.map")
  if (response) return response
  const b = await body(request)
  const id = typeof b?.id === "string" ? b.id.trim().toLowerCase() : ""
  const action = b?.action
  if (!PHOTO_MAP_ID.test(id) || (action !== "start" && action !== "live" && action !== "discard")) return fail(400, "bad_request")
  if (!canDispatch()) return fail(503, "not_configured", { reason: "Add GITHUB_DISPATCH_TOKEN to the deployment's environment variables (a GitHub token with Actions read and write on this repository)." })
  try {
    if (action === "start") {
      if (!isDatabaseConfigured()) return fail(503, "no_database")
      const m = await photoMapPhotoCount(id)
      if (!m) return fail(404, "not_found")
      if (m.photos === 0) return fail(409, "no_photo", { reason: "This one has no photo to map from." })
      // One mapping at a time, and none while a finished map waits.
      const job = (await fullMapJobs([id])).jobs[id]
      if (job && ["mapping", "ready", "going_live", "throwing_away"].includes(job.state)) return fail(409, "busy", { reason: "Claude is already on this one: see where it has got to below." })
      const r = await startFullMap(id)
      if (!r.ok) return fail(502, "dispatch_failed", { reason: fullMapDispatchFailure(r.status) })
      await audit(staff, "photomaps.mapfully", m.venueId, { photoMap: id, budgetUsd: FULL_MAP_BUDGET_USD })
      return ok({ started: true })
    }
    const r = await decideFullMap(id, action)
    if (r.error === "no_map") return fail(409, "no_map", { reason: "There is no finished map waiting for this one: it may already be live or thrown away." })
    if (!r.ok) return fail(502, "dispatch_failed", { reason: fullMapDispatchFailure(r.status) })
    await audit(staff, action === "live" ? "photomaps.mapfully.live" : "photomaps.mapfully.discard", id, { photoMap: id })
    return ok({ started: true })
  } catch (err) {
    return failed("start the full mapping", err)
  }
}
