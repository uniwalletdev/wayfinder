// Run now: starts the funding finder straight away instead of waiting for
// Monday. docs/funding.md; src/lib/funding/run.ts.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail } from "@/lib/backoffice/http"
import { canDispatch, startFundingFinder, workflowUrl } from "@/lib/backoffice/pipeline"
import { RUN_NOT_SET_UP, RUN_COOLDOWN_MINUTES, cooldownLeft, dispatchFailure } from "@/lib/funding/run"
import { lastManualRun } from "@/lib/funding/data"

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "funding.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  if (!canDispatch()) return fail(503, "run_not_configured", { reason: RUN_NOT_SET_UP })
  try {
    const last = await lastManualRun()
    const wait = cooldownLeft(last?.at ?? null, Date.now())
    if (wait > 0) return fail(429, "run_too_soon", { reason: `The finder started less than ${RUN_COOLDOWN_MINUTES} minutes ago and is probably still running. Try again in ${wait} min.` })
    const started = await startFundingFinder(`Started from the Funding page by ${staff.email ?? staff.name}.`)
    if (!started.ok) {
      console.warn("Funding finder: Run now refused:", started.error)
      return fail(502, "run_failed", { reason: dispatchFailure(started.status) })
    }
    const sessionUrl = workflowUrl("funding-finder.yml")
    await audit(staff, "funding.run", null, { sessionUrl })
    return ok({ ok: true, sessionUrl })
  } catch (err) {
    console.warn("Funding finder: could not start a run:", err instanceof Error ? err.message : err)
    return fail(502, "run_failed", { reason: "Could not reach GitHub to start the finder. Try again in a few minutes." })
  }
}
