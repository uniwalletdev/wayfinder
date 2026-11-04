// How social posts go out: the mode (manual, auto, autopilot), the platforms
// automatic posting sends to, and which accounts are connected.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { audit, requireStaff } from "@/lib/backoffice/staff"
import { getSettings, saveSettings } from "@/lib/social/posts"
import { parseSettings } from "@/lib/social/autopost"
import { statuses } from "@/lib/social/connections"
import { secretOk } from "@/lib/social/accounts"
import { ok, fail, failed, body } from "@/lib/backoffice/http"

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "social.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  try {
    const [settings, accounts] = await Promise.all([getSettings(), statuses()])
    return ok({ settings, accounts, secret: secretOk(process.env.SOCIAL_SECRET) })
  } catch (err) {
    return failed("read the social settings", err)
  }
}

export async function PUT(request: Request) {
  const { staff, response } = await requireStaff(request, "social.settings")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const settings = parseSettings(await body(request))
  if (!settings) return fail(400, "bad_settings")
  try {
    const before = await getSettings()
    await saveSettings(settings, staff.email ?? staff.userId)
    await audit(staff, "social.settings", "publishing", { from: before.mode, to: settings.mode, platforms: settings.platforms })
    return ok({ ok: true, settings })
  } catch (err) {
    return failed("save the social settings", err)
  }
}
