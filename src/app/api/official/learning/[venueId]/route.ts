// A hospital's own map managers see what the map suggests for their hospital,
// from how people use it (src/lib/learning), and approve or dismiss it. An
// approved staff-only or closed area goes on their Official map, with their
// other edits.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { requireMapEditor, recordEdit } from "@/lib/billing/map-editor"
import { suggestionQueue, decide, approveIntoOfficial } from "@/lib/learning/store"
import { VENUE_ID, fail, failed, noStore, readBody } from "@/lib/billing/edit-route"
import { rateLimit, LIMITS, BODY_LIMITS } from "@/lib/rate-limit"

export async function GET(request: Request, { params }: { params: Promise<{ venueId: string }> }) {
  const { venueId } = await params
  if (!VENUE_ID.test(venueId)) return fail(404, "not_found")
  const { response } = await requireMapEditor(request, venueId)
  if (response) return response
  try {
    const { items } = await suggestionQueue(venueId)
    return Response.json({ items }, { headers: noStore })
  } catch (err) {
    return failed("read suggestions", err)
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ venueId: string }> }) {
  const limited = rateLimit(request, "officialEdit", LIMITS.officialEdit.limit, LIMITS.officialEdit.windowMs)
  if (limited) return limited
  const { venueId } = await params
  if (!VENUE_ID.test(venueId)) return fail(404, "not_found")
  const { editor, response } = await requireMapEditor(request, venueId)
  if (response) return response
  const b = await readBody(request, BODY_LIMITS.officialEdit)
  if (b instanceof Response) return b
  const { suggestionId, decision } = b
  if (typeof suggestionId !== "string" || suggestionId.length > 300 || (decision !== "approved" && decision !== "rejected")) return fail(400, "bad_request")
  try {
    const by = editor.user.primaryEmail
    const r = decision === "approved" ? await approveIntoOfficial(venueId, suggestionId, by) : await decide(venueId, suggestionId, "rejected", by)
    if ("error" in r) return fail(404, r.error)
    await recordEdit(editor, `map.learning.${decision}`, { suggestion: suggestionId })
    return Response.json({ ok: true, ...r }, { headers: noStore })
  } catch (err) {
    return failed("record a decision", err)
  }
}
