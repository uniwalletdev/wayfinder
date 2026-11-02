// Whether the signed-in person may edit this hospital's Official map, so the
// app knows to publish their changes instead of keeping them on the device.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured } from "@/lib/db"
import { billingSetup, currentHospitalUser } from "@/lib/billing/account"
import { editorFor } from "@/lib/billing/map-editor"
import { VENUE_ID, noStore } from "@/lib/billing/edit-route"

export async function GET(_request: Request, { params }: { params: Promise<{ venueId: string }> }) {
  const { venueId } = await params
  const no = Response.json({ canEdit: false }, { headers: noStore })
  if (!VENUE_ID.test(venueId) || !isDatabaseConfigured() || !billingSetup().ready) return no
  try {
    const user = await currentHospitalUser()
    const editor = user ? await editorFor(user, venueId) : null
    return editor ? Response.json({ canEdit: true, orgName: editor.orgName }, { headers: noStore }) : no
  } catch {
    return no
  }
}
