// Approve, reject, reopen or mark published one social post, edit its
// captions (checked again by the same rules as the generator's) or its notes.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { audit, requireStaff } from "@/lib/backoffice/staff"
import { changePost, deletePost, type PostChange } from "@/lib/social/posts"
import { isAction } from "@/lib/social/status"
import { readCappedJson } from "@/lib/rate-limit"
import { ok, fail, failed } from "@/lib/backoffice/http"

const ID = /^[a-z0-9][a-z0-9-]{0,99}$/

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { staff, response } = await requireStaff(request, "social.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const { id } = await params
  if (!ID.test(id)) return fail(404, "not_found")
  // Five captions of a few thousand characters each.
  const read = await readCappedJson<Record<string, unknown>>(request, 64 * 1024)
  const b = read.ok && read.body && typeof read.body === "object" ? read.body : null
  if (!b) return fail(400, "bad_request")
  const change: PostChange = {}
  if (b.action !== undefined) {
    if (!isAction(b.action)) return fail(400, "bad_action")
    change.action = b.action
  }
  if (b.captions !== undefined) {
    const c = b.captions
    if (!c || typeof c !== "object" || Array.isArray(c)) return fail(400, "bad_captions")
    const entries = Object.entries(c as Record<string, unknown>)
    if (!entries.length || entries.some(([, v]) => typeof v !== "string" || !v.trim() || v.length > 5000)) return fail(400, "bad_captions")
    change.captions = Object.fromEntries(entries.map(([k, v]) => [k, (v as string).trim()]))
  }
  if (b.notes !== undefined) {
    if (typeof b.notes !== "string") return fail(400, "bad_notes")
    change.notes = b.notes.slice(0, 2000)
  }
  if (!change.action && !change.captions && change.notes === undefined) return fail(400, "nothing_to_change")
  try {
    const result = await changePost(id, change, staff.email ?? staff.userId)
    if ("error" in result) return fail(result.status, result.error)
    await audit(staff, `social.${result.changed.join("+")}`, id, { post: id, status: result.post.status })
    return ok({ ok: true, post: result.post })
  } catch (err) {
    return failed("change a social post", err)
  }
}

// Delete a post that has not gone out anywhere.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { staff, response } = await requireStaff(request, "social.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const { id } = await params
  if (!ID.test(id)) return fail(404, "not_found")
  try {
    const result = await deletePost(id)
    if (result === "not_found") return fail(404, "not_found")
    if (result === "already_posted") return fail(409, "already_posted")
    await audit(staff, "social.delete", id, { post: id })
    return ok({ ok: true })
  } catch (err) {
    return failed("delete a social post", err)
  }
}
