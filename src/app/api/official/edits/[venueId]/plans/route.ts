// A hospital's staff upload a floor plan for its Official map, placed on the
// map in Upload plan. It replaces the plan shown for that floor; the one it
// replaced is kept, so the change can be undone.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { requireMapEditor, recordEdit } from "@/lib/billing/map-editor"
import { addPlan } from "@/lib/billing/map-edits"
import { parsePlan, PLAN_MAX_BYTES } from "@/lib/official-edits"
import { VENUE_ID, fail, failed, noStore, readBody } from "@/lib/billing/edit-route"
import { rateLimit, LIMITS, BODY_LIMITS } from "@/lib/rate-limit"

export async function POST(request: Request, { params }: { params: Promise<{ venueId: string }> }) {
  const limited = rateLimit(request, "officialEdit", LIMITS.officialEdit.limit, LIMITS.officialEdit.windowMs)
  if (limited) return limited
  const { venueId } = await params
  if (!VENUE_ID.test(venueId)) return fail(404, "not_found")
  const { editor, response } = await requireMapEditor(request, venueId)
  if (response) return response
  const b = await readBody(request, BODY_LIMITS.officialPlan)
  if (b instanceof Response) return b
  const plan = parsePlan(b)
  if (!plan) return fail(400, `A PNG, JPEG or WebP image up to ${PLAN_MAX_BYTES / 1024 / 1024} MB, placed on the map`)
  try {
    const id = await addPlan(venueId, plan, editor.user.primaryEmail)
    await recordEdit(editor, "map.edit.plan", { floor: plan.floor, label: plan.label, plan: id })
    return Response.json({ ok: true, id, imageUrl: `/api/official/plans/${id}` }, { headers: noStore })
  } catch (err) {
    return failed("add a floor plan", err)
  }
}
