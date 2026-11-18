// The indoor maps from OpenStreetMap, rated (src/lib/world-quality.ts): which
// are good enough to promote, which are thin, and which hospitals might be
// worth asking for their own map. Read-only.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { requireStaff } from "@/lib/backoffice/staff"
import { ok, fail, failed } from "@/lib/backoffice/http"
import { indoorCatalog, worldAvailable } from "@/lib/world-db"
import { SEED_VENUES } from "@/lib/venues"
import { hospitalPages } from "@/lib/hospital-pages"

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "coverage.view")
  if (response) return response
  if (!worldAvailable()) return fail(503, "no_database")
  try {
    const maps = await indoorCatalog(new Set(hospitalPages(SEED_VENUES).map((p) => p.slug)))
    return ok({ maps })
  } catch (err) {
    return failed("read the indoor maps", err)
  }
}
