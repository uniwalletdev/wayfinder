// A hospital's staff add routes walked in Survey Mode to its Official map:
// the corridors routing follows.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { requireMapEditor, recordEdit } from "@/lib/billing/map-editor"
import { addTrails } from "@/lib/billing/map-edits"
import { parseTrail } from "@/lib/official-edits"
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
  if (!Array.isArray(b.trails) || !b.trails.length || b.trails.length > 50) return fail(400, "bad_request")
  const trails = b.trails.map(parseTrail)
  if (trails.some((t) => !t)) return fail(400, "bad_trail")
  try {
    const n = await addTrails(venueId, trails as NonNullable<(typeof trails)[number]>[], editor.user.primaryEmail)
    await recordEdit(editor, "map.edit.trails", { count: n })
    return Response.json({ ok: true, count: n }, { headers: noStore })
  } catch (err) {
    return failed("add walked routes", err)
  }
}
