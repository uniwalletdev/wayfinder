// Delete every post of a week that has not gone out anywhere, so the week
// can be drafted afresh (the Social drafts workflow never replaces a post
// someone has approved).
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { audit, requireStaff } from "@/lib/backoffice/staff"
import { clearWeek } from "@/lib/social/posts"
import { ok, fail, failed, body } from "@/lib/backoffice/http"

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "social.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const b = await body(request)
  const week = typeof b?.week === "string" ? b.week : ""
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return fail(400, "bad_week")
  try {
    const result = await clearWeek(week)
    await audit(staff, "social.clear", week, { week, ...result })
    return ok({ ok: true, ...result })
  } catch (err) {
    return failed("clear the week", err)
  }
}
