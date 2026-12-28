// Funding: every application Findway has sent or is waiting on, and the facts
// used to answer funders. docs/funding.md.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail, failed } from "@/lib/backoffice/http"
import { readCappedJson } from "@/lib/rate-limit"
import { cleanAnswers } from "@/lib/funding/profile"
import { readTracker, looksWrong, MAX_CSV_BYTES } from "@/lib/funding/applications"
import { getProfile, saveProfile, listApplications, countApplications, replaceApplications } from "@/lib/funding/data"

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "funding.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  try {
    const [profile, applications] = await Promise.all([getProfile(), listApplications()])
    return ok({ profile, applications: applications.rows, loadedAt: applications.loadedAt })
  } catch (err) {
    return failed("load funding", err)
  }
}

// { csv }: the tracker sheet as a CSV file. It replaces the list.
export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "funding.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const read = await readCappedJson<{ csv?: unknown }>(request, MAX_CSV_BYTES * 2)
  if (!read.ok || !read.body || typeof read.body !== "object") return fail(400, "bad_request", { reason: "The file could not be read, or is too big." })
  const list = readTracker(read.body.csv)
  if (!list.ok) return fail(400, "bad_file", { reason: list.reason })
  try {
    const have = await countApplications()
    if (looksWrong(have, list.rows.length))
      return fail(409, "much_smaller", { reason: `This file has ${list.rows.length} applications and the list here has ${have}, so nothing was changed. Check it is the whole tracker.` })
    await replaceApplications(list.rows, staff.userId)
    await audit(staff, "funding.applications", null, { rows: list.rows.length, before: have })
    return ok({ ok: true, rows: list.rows.length })
  } catch (err) {
    return failed("load applications", err)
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
