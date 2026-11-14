// What a paying hospital's staff have changed on its Official map, and undoing
// it: one change, or all of them. Undone changes are kept, marked removed.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { audit, requireStaff } from "@/lib/backoffice/staff"
import { getSite } from "@/lib/billing/store"
import { listEdits, undoAll, undoEdit } from "@/lib/billing/map-edits"
import { ok, fail, failed, body } from "@/lib/backoffice/http"

type Ctx = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f-]{36}$/i

export async function GET(request: Request, { params }: Ctx) {
  const { response } = await requireStaff(request, "customers.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const { id } = await params
  if (!UUID.test(id)) return fail(404, "not_found")
  try {
    const site = await getSite(id)
    if (!site) return fail(404, "not_found")
    return ok({ venueId: site.venueId, venueName: site.venueName, edits: await listEdits(site.venueId) })
  } catch (err) {
    return failed("list map edits", err)
  }
}

export async function POST(request: Request, { params }: Ctx) {
  const { staff, response } = await requireStaff(request, "customers.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const { id } = await params
  if (!UUID.test(id)) return fail(404, "not_found")
  const b = await body(request)
  try {
    const site = await getSite(id)
    if (!site) return fail(404, "not_found")
    if (b?.action === "undo_all") {
      const n = await undoAll(site.venueId)
      await audit(staff, "map.undo_all", site.venueId, { name: site.venueName, count: n })
      return ok({ ok: true, undone: n })
    }
    const kind = b?.kind
    if (b?.action !== "undo" || (kind !== "place" && kind !== "plan" && kind !== "trail" && kind !== "area") || typeof b.editId !== "string") return fail(400, "bad_request")
    if (!(await undoEdit(site.venueId, kind, b.editId))) return fail(404, "no_such_edit")
    await audit(staff, "map.undo", site.venueId, { name: site.venueName, kind, editId: b.editId, what: typeof b.what === "string" ? b.what.slice(0, 200) : undefined })
    return ok({ ok: true })
  } catch (err) {
    return failed("undo a map edit", err)
  }
}
