// A hospital's staff mark parts of a floor staff only or closed on its
// Official map. Routing keeps visitors out of staff areas and everyone out of
// closed ones (src/lib/routing.ts).
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { requireMapEditor, recordEdit } from "@/lib/billing/map-editor"
import { addAreas } from "@/lib/billing/map-edits"
import { parseArea } from "@/lib/official-edits"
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
  if (!Array.isArray(b.areas) || !b.areas.length || b.areas.length > 50) return fail(400, "bad_request")
  const areas = b.areas.map(parseArea)
  if (areas.some((a) => !a)) return fail(400, "bad_area")
  try {
    const ids = await addAreas(venueId, areas as NonNullable<(typeof areas)[number]>[], editor.user.primaryEmail)
    await recordEdit(editor, "map.edit.areas", { count: ids.length })
    return Response.json({ ok: true, ids }, { headers: noStore })
  } catch (err) {
    return failed("mark areas", err)
  }
}
