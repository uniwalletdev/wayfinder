// Funding: the facts used to answer funders. The applications are read by
// ./outreach. docs/funding.md.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail, failed } from "@/lib/backoffice/http"
import { readCappedJson } from "@/lib/rate-limit"
import { cleanAnswers } from "@/lib/funding/profile"
import { getProfile, saveProfile } from "@/lib/funding/data"

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "funding.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  try {
    return ok({ profile: await getProfile() })
  } catch (err) {
    return failed("load funding", err)
  }
}

// { profile: { key: answer } } from the facts form.
export async function PATCH(request: Request) {
  const { staff, response } = await requireStaff(request, "funding.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  // The facts form carries up to 19 answers of up to 2,000 characters: more
  // than the usual 8 KB a back office change may send.
  const read = await readCappedJson<Record<string, unknown>>(request, 64 * 1024)
  const b = read.ok && read.body && typeof read.body === "object" && !Array.isArray(read.body) ? read.body : null
  if (!b) return fail(400, "bad_request")
  try {
    const answers = cleanAnswers(b.profile)
    if (!Object.keys(answers).length) return fail(400, "bad_request")
    const changed = await saveProfile(answers, staff.userId)
    if (changed.length) await audit(staff, "funding.profile", null, { fields: changed })
    return ok({ ok: true, changed })
  } catch (err) {
    return failed("update funding", err)
  }
}
