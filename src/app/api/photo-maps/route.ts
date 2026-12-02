// A visitor's map made from a photo of a hospital's wall map ("Snap the
// hospital map"): kept for Findway's staff to approve in the back office
// before anyone else sees it (src/lib/photo-maps.ts). Nothing is shown to
// others until then.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured } from "@/lib/db"
import { rateLimit, readCappedJson, LIMITS, BODY_LIMITS } from "@/lib/rate-limit"
import { parsePhotoMap, submitPhotoMap } from "@/lib/photo-maps"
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
