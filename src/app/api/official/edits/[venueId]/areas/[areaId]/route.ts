// A hospital's staff take a staff-only or closed area off their Official map.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { requireMapEditor, recordEdit } from "@/lib/billing/map-editor"
import { undoEdit } from "@/lib/billing/map-edits"
import { VENUE_ID, fail, failed, noStore } from "@/lib/billing/edit-route"
import { rateLimit, LIMITS } from "@/lib/rate-limit"

export async function DELETE(request: Request, { params }: { params: Promise<{ venueId: string; areaId: string }> }) {
  const limited = rateLimit(request, "officialEdit", LIMITS.officialEdit.limit, LIMITS.officialEdit.windowMs)
  if (limited) return limited
  const { venueId, areaId } = await params
  if (!VENUE_ID.test(venueId)) return fail(404, "not_found")
  const { editor, response } = await requireMapEditor(request, venueId)
  if (response) return response
  try {
    if (!(await undoEdit(venueId, "area", areaId))) return fail(404, "no_such_area")
    await recordEdit(editor, "map.edit.area_removed", { area: areaId })
    return Response.json({ ok: true }, { headers: noStore })
  } catch (err) {
    return failed("remove an area", err)
  }
}
