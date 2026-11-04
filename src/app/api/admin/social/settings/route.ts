// How social posts go out: the mode (manual, auto, autopilot), the platforms
// automatic posting sends to, and whether the posting service is connected.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { audit, requireStaff } from "@/lib/backoffice/staff"
import { getSettings, saveSettings } from "@/lib/social/posts"
import { parseSettings } from "@/lib/social/autopost"
import { connection } from "@/lib/social/publisher"
import { ok, fail, failed, body } from "@/lib/backoffice/http"

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "social.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  try {
    const [settings, conn] = await Promise.all([getSettings(), connection()])
    return ok({ settings, connection: conn, scheduler: (process.env.SOCIAL_CRON_SECRET?.trim().length ?? 0) >= 16 })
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
