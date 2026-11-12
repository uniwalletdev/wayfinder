// Post an approved social post now: to every connected platform of its own
// not yet sent, whatever the mode and the time. Also the
// retry after automatic posting gave up on a platform.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300
import { isDatabaseConfigured } from "@/lib/db"
import { audit, requireStaff } from "@/lib/backoffice/staff"
import { forgetResult, getPost, resetAttempts } from "@/lib/social/posts"
import { SOCIAL_PLATFORMS } from "@/lib/social/campaign"
import { postNow } from "@/lib/social/publisher"
import { ok, fail, failed } from "@/lib/backoffice/http"

const ID = /^[a-z0-9][a-z0-9-]{0,99}$/

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { staff, response } = await requireStaff(request, "social.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const { id } = await params
  if (!ID.test(id)) return fail(404, "not_found")
  try {
    // { again: "facebook" }: send to a platform it already went to once more
    // (it went to the wrong account, or was deleted there).
    const body = (await request.json().catch(() => null)) as { again?: unknown } | null
    const again = typeof body?.again === "string" ? body.again : null
    if (again !== null) {
      if (!(SOCIAL_PLATFORMS as readonly string[]).includes(again)) return fail(400, "bad_platform")
      if (!(await forgetResult(id, again))) return fail(409, "not_approved")
    }
    await resetAttempts(id)
    const result = await postNow(id)
    if ("error" in result) return fail(result.error === "not_found" ? 404 : result.error === "no_secret" ? 503 : 409, result.error)
    await audit(staff, "social.post_now", id, { post: id, again, sent: result.sent, failed: result.failed.map((f) => f.platform) })
    return ok({ ok: true, result, post: await getPost(id) })
  } catch (err) {
    return failed("post a social post", err)
  }
}
