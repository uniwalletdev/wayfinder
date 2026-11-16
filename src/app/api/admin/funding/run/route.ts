// Run now: starts the funding finder straight away instead of waiting for
// Monday. docs/funding.md; src/lib/funding/run.ts.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail } from "@/lib/backoffice/http"
import { runConfig, RUN_PROBLEMS, RUN_COOLDOWN_MINUTES, cooldownLeft, fireRequest, fireFailure } from "@/lib/funding/run"
import { lastManualRun } from "@/lib/funding/data"

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "funding.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const config = runConfig(process.env)
  if (!config.ok) return fail(503, "run_not_configured", { reason: RUN_PROBLEMS[config.problem] })
  try {
    const last = await lastManualRun()
    const wait = cooldownLeft(last?.at ?? null, Date.now())
    if (wait > 0) return fail(429, "run_too_soon", { reason: `The finder started less than ${RUN_COOLDOWN_MINUTES} minutes ago and is probably still running. Try again in ${wait} min.` })
    const req = fireRequest(config.url, config.token, `Started from the Funding page in Findway's back office by ${staff.email ?? staff.name}.`)
    const res = await fetch(req.url, { ...req.init, signal: AbortSignal.timeout(20_000), cache: "no-store" })
    const data = (await res.json().catch(() => ({}))) as { claude_code_session_url?: unknown; claude_code_session_id?: unknown }
    if (!res.ok) {
      console.warn("Funding finder: Run now refused:", res.status)
      return fail(502, "run_failed", { reason: fireFailure(res.status) })
    }
    const sessionUrl = typeof data.claude_code_session_url === "string" && data.claude_code_session_url.startsWith("https://claude.ai/") ? data.claude_code_session_url : null
    await audit(staff, "funding.run", null, { sessionUrl })
    return ok({ ok: true, sessionUrl })
  } catch (err) {
    console.warn("Funding finder: could not start a run:", err instanceof Error ? err.message : err)
    return fail(502, "run_failed", { reason: "Could not reach Anthropic to start the finder. Try again in a few minutes." })
  }
}
