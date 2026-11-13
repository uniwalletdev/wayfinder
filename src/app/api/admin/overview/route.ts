// The back office's front page: what Findway holds, and what needs attention.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured, query } from "@/lib/db"
import { requireStaff, ownerEmails } from "@/lib/backoffice/staff"
import { SEED_VENUES } from "@/lib/venues"
import { hospitalPages } from "@/lib/hospital-pages"
import { overview, listAudit } from "@/lib/backoffice/data"
import { countAccounts } from "@/lib/backoffice/accounts"
import { can } from "@/lib/backoffice/roles"
import { ok, failed } from "@/lib/backoffice/http"

export async function GET(request: Request) {
  const { staff, response } = await requireStaff(request, "overview.view")
  if (response) return response
  const accounts = await countAccounts()
  if (!isDatabaseConfigured()) return ok({ database: false, accounts })
  try {
    const [data, audit] = await Promise.all([
      overview(),
      can(staff.role, "audit.view") ? listAudit({ limit: 6, offset: 0 }).then((r) => r.entries) : Promise.resolve(null),
    ])
    // The owners named in ADMIN_EMAILS have a staff role without a stored row.
    const owners = ownerEmails().map((e) => e.toLowerCase())
    const stored = owners.length
      ? (await query<{ n: number }>("select count(*)::int as n from public.backoffice_members where lower(email) = any($1)", [owners])).rows[0].n
      : 0
    // The hospital maps built into Findway, beside the venues people share.
    const pages = hospitalPages(SEED_VENUES)
    const maps = { total: pages.length, verified: pages.filter((p) => p.venue.verified).length }
    return ok({ ...data, staff: data.staff + owners.length - stored, maps, accounts, audit })
  } catch (err) {
    return failed("read the overview", err)
  }
}
