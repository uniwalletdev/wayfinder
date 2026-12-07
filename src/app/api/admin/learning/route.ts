// The map-learning review queue (src/lib/learning): what the map suggests from
// how people use it, for Findway's staff to approve or dismiss, and what has
// been approved, to undo.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
// Learn now runs the same rebuild as the nightly job.
export const maxDuration = 300
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail, failed, body } from "@/lib/backoffice/http"
import { suggestionQueue, decide, undoDecision, learningStatus, rebuildLearning } from "@/lib/learning/store"
import { notesReader } from "@/lib/learning/ai-notes"
import { VENUE_ID } from "@/lib/billing/edit-route"

const n = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "learning.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  try {
    const [queue, status] = await Promise.all([suggestionQueue(), learningStatus()])
    // Whether the nightly job can ask this site to learn: it needs the same
    // LEARNING_SECRET here and in the repository's secrets.
    const nightly = (process.env.LEARNING_SECRET?.trim().length ?? 0) >= 32
    return ok({ ...queue, status: { ...status, nightly, notes: notesReader() } })
  } catch (err) {
    return failed("read the map-learning queue", err)
  }
}

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "learning.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const b = await body(request)
  if (!b) return fail(400, "bad_request")
  try {
    // Learn now: what the nightly job does, without waiting for it.
    if (b.rebuild === true) {
      const r = await rebuildLearning()
      await audit(staff, "learning.rebuild", null, r)
      return ok({
        done: `Learned from ${n(r.venues, "hospital")}: ${r.suggestions} to review, ${n(r.zones, "spot")} and ${n(r.closures, "closure")} routes go round${r.notesRead ? `, ${n(r.notesRead, "note")} read` : ""}.`,
      })
    }
    if (typeof b.undo === "string") {
      if (!(await undoDecision(b.undo))) return fail(404, "no_such_decision")
      await audit(staff, "learning.undo", b.undo)
      return ok({ done: "Taken off: routes no longer use it." })
    }
    const { venueId, suggestionId, decision } = b
    if (typeof venueId !== "string" || !VENUE_ID.test(venueId) || typeof suggestionId !== "string" || suggestionId.length > 300 || (decision !== "approved" && decision !== "rejected")) {
      return fail(400, "bad_request")
    }
    const r = await decide(venueId, suggestionId, decision, staff.email ?? staff.userId)
    if ("error" in r) return fail(404, r.error)
    await audit(staff, `learning.${decision}`, venueId, { suggestion: suggestionId })
    return ok(r)
  } catch (err) {
    return failed("record a map-learning decision", err)
  }
}
