// A hospital's staff change one place on its Official map: rename it, change
// its type or details, move it, or take it off the map. The place can be one
// the map shipped with or one they added.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { requireMapEditor, recordEdit } from "@/lib/billing/map-editor"
import { changePlace } from "@/lib/billing/map-edits"
import { shippedVenue } from "@/lib/billing/sites"
import { parsePlaceChange, type PlaceChange, type PlaceInput } from "@/lib/official-edits"
import { isObjectionable } from "@/lib/moderation"
import { VENUE_ID, fail, failed, noStore, readBody } from "@/lib/billing/edit-route"
import { rateLimit, LIMITS, BODY_LIMITS } from "@/lib/rate-limit"

type Ctx = { params: Promise<{ venueId: string; placeId: string }> }

async function apply(request: Request, ctx: Ctx, change: PlaceChange | "from-body") {
  const limited = rateLimit(request, "officialEdit", LIMITS.officialEdit.limit, LIMITS.officialEdit.windowMs)
  if (limited) return limited
  const { venueId, placeId } = await ctx.params
  if (!VENUE_ID.test(venueId) || !placeId || placeId.length > 120) return fail(404, "not_found")
  const { editor, response } = await requireMapEditor(request, venueId)
  if (response) return response
  let c: PlaceChange | null
  if (change === "from-body") {
    const b = await readBody(request, BODY_LIMITS.officialEdit)
    if (b instanceof Response) return b
    c = parsePlaceChange(b)
    if (!c) return fail(400, "bad_change")
    if (isObjectionable(c.name, c.description)) return fail(422, "name_not_allowed")
  } else c = change
  try {
    const venue = await shippedVenue(venueId)
    const w = venue?.waypoints.find((x) => x.id === placeId)
    const shipped: PlaceInput | null = w ? { name: w.name, type: w.type, coordinates: w.coordinates, floor: w.floor, description: w.description ?? null, staffOnly: w.staffOnly ?? null } : null
    const r = await changePlace(venueId, placeId, c, shipped, editor.user.primaryEmail)
    if (!r) return fail(404, "no_such_place")
    await recordEdit(editor, r.after.hidden ? "map.edit.remove" : "map.edit.change", {
      place: placeId,
      from: r.before.name,
      to: r.after.name,
      ...(c.coordinates || c.floor !== undefined ? { moved: true } : {}),
    })
    return Response.json({ ok: true }, { headers: noStore })
  } catch (err) {
    return failed("change a place", err)
  }
}

export function PATCH(request: Request, ctx: Ctx) {
  return apply(request, ctx, "from-body")
}

export function DELETE(request: Request, ctx: Ctx) {
  return apply(request, ctx, { hidden: true })
}
