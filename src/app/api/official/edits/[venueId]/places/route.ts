// A hospital's staff add places (wards, clinics, departments…) to its
// Official map: from Survey Mode, an uploaded plan, or one at a time.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { requireMapEditor, recordEdit } from "@/lib/billing/map-editor"
import { addPlaces } from "@/lib/billing/map-edits"
import { MAX_PLACES_PER_REQUEST, MAX_PLACES_PER_VENUE, parsePlace, type PlaceInput } from "@/lib/official-edits"
import { isObjectionable } from "@/lib/moderation"
import { VENUE_ID, fail, failed, noStore, readBody } from "@/lib/billing/edit-route"
import { rateLimit, LIMITS, BODY_LIMITS } from "@/lib/rate-limit"

export async function POST(request: Request, { params }: { params: Promise<{ venueId: string }> }) {
  const limited = rateLimit(request, "officialEdit", LIMITS.officialEdit.limit, LIMITS.officialEdit.windowMs)
  if (limited) return limited
  const { venueId } = await params
  if (!VENUE_ID.test(venueId)) return fail(404, "not_found")
  const { editor, response } = await requireMapEditor(request, venueId)
  if (response) return response
  const b = await readBody(request, BODY_LIMITS.officialEdit)
  if (b instanceof Response) return b
  if (!Array.isArray(b.places) || !b.places.length || b.places.length > MAX_PLACES_PER_REQUEST) return fail(400, "bad_request")
  const places: PlaceInput[] = []
  let rejected = 0
  for (const raw of b.places) {
    const p = parsePlace(raw)
    if (!p) return fail(400, "bad_place")
    // Shown to every visitor: the same word list as shared places.
    if (isObjectionable(p.name, p.description)) rejected++
    else places.push(p)
  }
  if (!places.length) return fail(422, "name_not_allowed")
  try {
    const r = await addPlaces(venueId, places, editor.user.primaryEmail)
    if ("full" in r) return fail(409, `A map can hold ${MAX_PLACES_PER_VENUE} added places`)
    await recordEdit(editor, "map.edit.add", { count: places.length, names: places.slice(0, 10).map((p) => p.name) })
    return Response.json({ ok: true, ids: r.ids, rejected }, { headers: noStore })
  } catch (err) {
    return failed("add places", err)
  }
}
