// A hospital's staff take an uploaded floor plan off their Official map.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { requireMapEditor, recordEdit } from "@/lib/billing/map-editor"
import { undoEdit } from "@/lib/billing/map-edits"
import { VENUE_ID, fail, failed, noStore } from "@/lib/billing/edit-route"
import { rateLimit, LIMITS } from "@/lib/rate-limit"

export async function DELETE(request: Request, { params }: { params: Promise<{ venueId: string; planId: string }> }) {
  const limited = rateLimit(request, "officialEdit", LIMITS.officialEdit.limit, LIMITS.officialEdit.windowMs)
  if (limited) return limited
  const { venueId, planId } = await params
  if (!VENUE_ID.test(venueId)) return fail(404, "not_found")
  const { editor, response } = await requireMapEditor(request, venueId)
  if (response) return response
  try {
    if (!(await undoEdit(venueId, "plan", planId))) return fail(404, "no_such_plan")
    await recordEdit(editor, "map.edit.plan_removed", { plan: planId })
    return Response.json({ ok: true }, { headers: noStore })
  } catch (err) {
    return failed("remove a floor plan", err)
  }
}
