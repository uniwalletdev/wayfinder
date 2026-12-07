import { rateLimit, LIMITS } from "@/lib/rate-limit"
import { isPlanReaderConfigured, parseDataUrl, readPlanImage } from "@/lib/plan-reader"

// A mapper can upload an existing floor plan (photo, scan, exported diagram)
// instead of walking it with Survey Mode, and a visitor can photograph a
// hospital's wall map (Snap the hospital map). We read the flattened image
// with Claude's vision model, or ChatGPT's when only OPENAI_API_KEY is set, to find labelled rooms and trace the corridors
// connecting them, in coordinates normalised to the image — the client then
// georeferences those onto the real map once the mapper positions the plan.
//
// Beyond simple labelled plans, this also understands hospital-trust style
// "site map sheets": a designed map (often with colour-coded zones) plus a
// Floor/Zone directory table listing every ward and department — including
// ones that are NOT drawn on the map itself, only listed. For those sheets the
// response carries a `sheet` block: where the map artwork is on the page, the
// zone colour palette, and the full directory (name, floor, zone). The client
// crops the artwork, samples the zone footprints, and places every directory
// entry on its zone at the right floor — turning one uploaded sheet into a
// complete multi-floor venue.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

// An uploaded plan is a base64 data URL, and the cost of reading it scales with
// its size. 8 MB is comfortably above a phone photo of a wall-mounted plan and
// well below anything that could be used to inflate a single call's cost.
const MAX_BODY_BYTES = 8 * 1024 * 1024

export async function POST(request: Request) {
  // Rate limit BEFORE the key check and before reading the body: the whole point
  // is to spend as little as possible on an abusive caller.
  const limited = rateLimit(request, "parse-plan", LIMITS.parsePlan.limit, LIMITS.parsePlan.windowMs)
  if (limited) return limited

  if (!isPlanReaderConfigured()) {
    // Not an error from the user's perspective — the feature just isn't wired up.
    return Response.json(
      { rooms: [], corridors: [], sheet: null, error: "not_configured", message: "AI plan-reading is not configured on the server." },
      { status: 200 }
    )
  }

  let body: { imageData?: string; venueName?: string; floor?: number }
  try {
    const text = await request.text()
    if (text.length > MAX_BODY_BYTES) {
      return Response.json(
        { rooms: [], corridors: [], sheet: null, error: "too_large", message: "That plan image is too large. Try a smaller photo." },
        { status: 413 }
      )
    }
    body = JSON.parse(text)
  } catch {
    return Response.json({ rooms: [], corridors: [], sheet: null, error: "bad_request" }, { status: 400 })
  }

  const parsed = typeof body.imageData === "string" ? parseDataUrl(body.imageData) : null
  if (!parsed) {
    return Response.json({ rooms: [], corridors: [], sheet: null, error: "bad_image" }, { status: 400 })
  }

  const venueName = typeof body.venueName === "string" && body.venueName.trim() ? body.venueName.trim() : "a building"
  const floor = typeof body.floor === "number" && isFinite(body.floor) ? body.floor : 0

  const reading = await readPlanImage(body.imageData as string, venueName, floor)
  if (!reading.ok) return Response.json({ rooms: [], corridors: [], sheet: null, error: reading.error, message: reading.message }, { status: 200 })
  return Response.json({ rooms: reading.rooms, corridors: reading.corridors, sheet: reading.sheet }, { status: 200 })
}
