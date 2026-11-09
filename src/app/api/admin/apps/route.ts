// Findway's apps on the App Store and Google Play (src/lib/backoffice/stores.ts),
// with the release workflow's recent runs. ?fresh=1 skips the ten-minute cache.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { requireStaff } from "@/lib/backoffice/staff"
import { appStoresReport } from "@/lib/backoffice/stores"
import { recentRuns, workflowUrl } from "@/lib/backoffice/pipeline"
import { ok } from "@/lib/backoffice/http"

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "apps.view")
  if (response) return response
  const fresh = new URL(request.url).searchParams.get("fresh") === "1"
  const [report, runs] = await Promise.all([appStoresReport(fresh), recentRuns("mobile.yml", 5)])
  return ok({ ...report, releaseWorkflow: { url: workflowUrl("mobile.yml"), ...runs } })
}
