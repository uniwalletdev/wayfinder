// Investor outreach for the Funding page. Reads the Google Sheet first when the
// last sync is over 10 minutes old, so the page is current even if the
// schedule is running late. docs/funding.md.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff } from "@/lib/backoffice/staff"
import { ok, fail, failed } from "@/lib/backoffice/http"
import { getOutreach, syncOutreach } from "@/lib/funding/outreach-sync"

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "funding.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  try {
    await syncOutreach()
    return ok(await getOutreach())
  } catch (err) {
    return failed("load investor outreach", err)
  }
}
