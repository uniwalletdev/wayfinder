// POST /api/read-sign { imageData, venueName } → { names: string[] }: the place
// names on a sign a visitor photographed to say where they are ("Where are you
// now?" in the app). The app matches them against the hospital's map. The
// photo is read and forgotten: nothing is stored.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 30

import { rateLimit, readCappedJson, LIMITS, BODY_LIMITS } from "@/lib/rate-limit"
import { isPlanReaderConfigured, parseDataUrl, readSign } from "@/lib/plan-reader"

export async function POST(request: Request) {
  const limited = rateLimit(request, "read-sign", LIMITS.readSign.limit, LIMITS.readSign.windowMs)
  if (limited) return limited
  if (!isPlanReaderConfigured()) return Response.json({ names: [], error: "not_configured" }, { status: 503 })
  const read = await readCappedJson<{ imageData?: unknown; venueName?: unknown }>(request, BODY_LIMITS.readSign)
  if (!read.ok) return Response.json({ names: [], error: read.reason === "too_large" ? "too_large" : "bad_request" }, { status: read.reason === "too_large" ? 413 : 400 })
  const image = typeof read.body.imageData === "string" ? read.body.imageData : ""
  const venueName = typeof read.body.venueName === "string" ? read.body.venueName.slice(0, 120) : "the hospital"
  if (!parseDataUrl(image)) return Response.json({ names: [], error: "bad_image" }, { status: 400 })
  const result = await readSign(image, venueName)
  if (!result.ok) return Response.json({ names: [], error: result.error }, { status: 502 })
  return Response.json({ names: result.names }, { headers: { "cache-control": "no-store" } })
}
