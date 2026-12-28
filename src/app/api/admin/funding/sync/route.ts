// Sync now: copies the investor outreach sheet straight away. docs/funding.md.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail } from "@/lib/backoffice/http"
import { OUTREACH_NOT_SET_UP, syncOutreach } from "@/lib/funding/outreach-sync"

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "funding.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const result = await syncOutreach({ force: true })
  if (result.status === "not_set_up") return fail(503, "sync_not_configured", { reason: OUTREACH_NOT_SET_UP })
  if (result.status === "failed") return fail(502, "sync_failed", { reason: result.reason })
  if (result.status === "synced") await audit(staff, "funding.outreach_sync", null, { rows: result.rows, changed: result.changed })
  return ok(result)
}
