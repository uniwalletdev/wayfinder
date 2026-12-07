// A visitor's map made from a photo of a hospital's wall map ("Snap the
// hospital map"): kept for Findway's staff to approve in the back office
// before anyone else sees it (src/lib/photo-maps.ts). Nothing is shown to
// others until then.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured } from "@/lib/db"
import { rateLimit, readCappedJson, LIMITS, BODY_LIMITS } from "@/lib/rate-limit"
import { parsePhotoMap, photoMapStatuses, submitPhotoMap } from "@/lib/photo-maps"
import { sweepExpiredData } from "@/lib/retention"

export async function POST(request: Request) {
  const limited = rateLimit(request, "photoMap", LIMITS.photoMap.limit, LIMITS.photoMap.windowMs)
  if (limited) return limited
  const read = await readCappedJson<Record<string, unknown>>(request, BODY_LIMITS.photoMap)
  if (!read.ok) return Response.json({ ok: false, error: read.reason }, { status: read.reason === "too_large" ? 413 : 400 })
  const b = read.body
  if (!b || typeof b !== "object" || Array.isArray(b)) return Response.json({ ok: false, error: "bad_request" }, { status: 400 })
  const m = parsePhotoMap(b)
  if ("error" in m) return Response.json({ ok: false, error: m.error }, { status: 400 })
  if (!isDatabaseConfigured()) return Response.json({ ok: false, error: "unavailable" }, { status: 503 })
  sweepExpiredData()
  try {
    const id = await submitPhotoMap(m)
    return Response.json({ ok: true, id })
  } catch (err) {
    console.warn("Could not store a photo map:", err instanceof Error ? err.message : err)
    return Response.json({ ok: false, error: "store_failed" }, { status: 500 })
  }
}

// Has a photo I sent been put on the map? ?ids= the ids this phone was given
// when it sent its photos (at most 10). Answers for those ids only: they are
// random, so a phone can only ever learn about its own.
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export async function GET(request: Request) {
  const limited = rateLimit(request, "photoMapStatus", LIMITS.photoMapStatus.limit, LIMITS.photoMapStatus.windowMs)
  if (limited) return limited
  const ids = [...new Set((new URL(request.url).searchParams.get("ids") ?? "").split(",").map((s) => s.trim()))].filter((s) => ID.test(s)).slice(0, 10)
  if (!ids.length) return Response.json({ ok: false, error: "bad_request" }, { status: 400 })
  if (!isDatabaseConfigured()) return Response.json({ ok: false, error: "unavailable" }, { status: 503 })
  try {
    return Response.json({ ok: true, photos: await photoMapStatuses(ids) }, { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.warn("Could not read photo map statuses:", err instanceof Error ? err.message : err)
    return Response.json({ ok: false, error: "read_failed" }, { status: 500 })
  }
}
