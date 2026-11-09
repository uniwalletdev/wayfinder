import "server-only"
import { requireHospitalUser, myOrg, type HospitalUser } from "./account"
import { liveSiteFor, type OrgSite } from "./store"
import { canOrg } from "./org-roles"
import { isOfficial } from "./status"
import { query } from "../db"

// Who may edit a hospital's Official map: a manager of the organisation that
// lists it, while the listing is Official. Checked on every write.

export type MapEditor = { user: HospitalUser; site: OrgSite; orgName: string }

const json = (status: number, error: string) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } })

export async function editorFor(user: HospitalUser, venueId: string): Promise<MapEditor | null> {
  const site = await liveSiteFor(venueId)
  if (!site || !isOfficial(site.status)) return null
  const org = await myOrg(user, site.orgId)
  return org && canOrg(org.role, "map.edit") ? { user, site, orgName: org.name } : null
}

export async function requireMapEditor(request: Request, venueId: string): Promise<{ editor: MapEditor; response?: undefined } | { response: Response; editor?: undefined }> {
  const { user, response } = await requireHospitalUser(request)
  if (response) return { response }
  const editor = await editorFor(user, venueId)
  if (!editor) return { response: json(403, "not_an_editor") }
  return { editor }
}

// One line in the audit log per change, so Findway's staff can see who
// changed what and undo it (/admin/customers).
export async function recordEdit(editor: MapEditor, action: string, detail: Record<string, unknown>): Promise<void> {
  try {
    await query(
      "insert into public.backoffice_audit (actor_id, actor_email, action, target, detail) values ($1, $2, $3, $4, $5)",
      [`org:${editor.site.orgId}`, editor.user.primaryEmail, action, editor.site.venueId, JSON.stringify({ name: editor.site.venueName, org: editor.orgName, ...detail })]
    )
  } catch (err) {
    console.warn("Could not record a map edit:", err instanceof Error ? err.message : err)
  }
}
