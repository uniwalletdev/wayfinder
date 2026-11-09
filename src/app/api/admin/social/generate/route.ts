// Draft a week of social posts: starts the Social drafts workflow on GitHub,
// which publishes the drafts here when it finishes (about ten minutes).
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { startSocialDrafts } from "@/lib/backoffice/pipeline"
import { ok, fail, failed, body } from "@/lib/backoffice/http"

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "social.generate")
  if (response) return response
  const b = await body(request)
  const week = typeof b?.week === "string" ? b.week : ""
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || new Date(`${week}T00:00:00Z`).getUTCDay() !== 1) return fail(400, "bad_week")
  const ai = b?.ai === true
  try {
    const result = await startSocialDrafts(week, ai)
    if (!result.ok) return fail(result.error === "not_configured" ? 503 : 502, result.error ?? "dispatch_failed")
    await audit(staff, "social.generate", week, { week, ai })
    return ok({ ok: true })
  } catch (err) {
    return failed("start the social drafts", err)
  }
}
