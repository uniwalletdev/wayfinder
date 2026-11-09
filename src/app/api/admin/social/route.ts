// The social posts of a week, the weeks there are, the visits each post's
// links brought, and whether a new week can be started from here.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff } from "@/lib/backoffice/staff"
import { listPosts, listWeeks, visitsSince } from "@/lib/social/posts"
import { canDispatch, recentRuns, workflowUrl } from "@/lib/backoffice/pipeline"
import { ok, fail, failed } from "@/lib/backoffice/http"

const WEEK = /^\d{4}-\d{2}-\d{2}$/

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "social.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const asked = new URL(request.url).searchParams.get("week")
  try {
    const [weeks, workflow] = await Promise.all([listWeeks(), recentRuns("social.yml", 3)])
    const week = asked && WEEK.test(asked) ? asked : weeks[0]?.week ?? null
    const posts = week ? await listPosts(week) : []
    const visits = week ? await visitsSince(week, posts.map((p) => p.id)) : []
    return ok({
      weeks,
      week,
      posts,
      visits,
      workflow: { canDispatch: canDispatch(), url: workflowUrl("social.yml"), runs: workflow.runs, error: workflow.error },
    })
  } catch (err) {
    return failed("list social posts", err)
  }
}
