// Funding: the facts the weekly funding finder may use, and what it found.
// docs/funding.md.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail, failed } from "@/lib/backoffice/http"
import { readCappedJson } from "@/lib/rate-limit"
import { cleanAnswers } from "@/lib/funding/profile"
import { isStatus, STATUS_LABELS } from "@/lib/funding/opportunities"
import { canDispatch, workflowUrl } from "@/lib/backoffice/pipeline"
import { RUN_NOT_SET_UP, stillRunning } from "@/lib/funding/run"
import { ANSWERS_NOT_SET_UP } from "@/lib/funding/answers"
import { getProfile, saveProfile, listOpportunities, setOpportunityStatus, lastFinderRun, lastManualRun } from "@/lib/funding/data"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "funding.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  try {
    const [profile, opportunities, lastRun, manual] = await Promise.all([getProfile(), listOpportunities(), lastFinderRun(), lastManualRun()])
    const ready = canDispatch()
    return ok({
      profile,
      opportunities,
      finder: {
        lastRun,
        // Every run of the GitHub workflow, for the details of one.
        runsUrl: workflowUrl("funding-finder.yml"),
        // Run now: whether it is set up, and the last time it was pressed.
        runNow: {
          ready,
          problem: ready ? null : RUN_NOT_SET_UP,
          lastStarted: manual,
          running: stillRunning(manual?.at ?? null, lastRun, Date.now()),
        },
      },
      // The answer helper needs a ChatGPT key on the site itself.
      answers: { ready: !!process.env.OPENAI_API_KEY?.trim(), problem: process.env.OPENAI_API_KEY?.trim() ? null : ANSWERS_NOT_SET_UP },
    })
  } catch (err) {
    return failed("load funding", err)
  }
}

// Either { profile: { key: answer } } from the facts form, or
// { id, status } to move an opportunity along.
export async function PATCH(request: Request) {
  const { staff, response } = await requireStaff(request, "funding.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  // The facts form carries up to 19 answers of up to 2,000 characters: more
  // than the usual 8 KB a back office change may send.
  const read = await readCappedJson<Record<string, unknown>>(request, 64 * 1024)
  const b = read.ok && read.body && typeof read.body === "object" && !Array.isArray(read.body) ? read.body : null
  if (!b) return fail(400, "bad_request")
  try {
    if ("profile" in b) {
      const answers = cleanAnswers(b.profile)
      if (!Object.keys(answers).length) return fail(400, "bad_request")
      const changed = await saveProfile(answers, staff.userId)
      if (changed.length) await audit(staff, "funding.profile", null, { fields: changed })
      return ok({ ok: true, changed })
    }
    const id = typeof b.id === "string" && UUID.test(b.id) ? b.id : ""
    if (!id || !isStatus(b.status)) return fail(400, "bad_request")
    const row = await setOpportunityStatus(id, b.status, staff.userId)
    if (!row) return fail(404, "not_found")
    await audit(staff, "funding.status", id, { name: row.name, status: b.status, label: STATUS_LABELS[b.status] })
    return ok({ ok: true })
  } catch (err) {
    return failed("update funding", err)
  }
}
