// The app versions live in the stores, for the apps' update prompt
// (src/components/UpdatePrompt.tsx): read from the App Store and Google Play
// (src/lib/backoffice/stores.ts, ten minutes' cache) and cached at the edge
// for an hour. A store that cannot be read answers null, and the apps then
// say nothing.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { appStoresReport } from "@/lib/backoffice/stores"
import { normalVersion, type AppVersions } from "@/lib/app-update"
import { APP_STORE_ID, PLAY_STORE_URL } from "@/lib/store-links"
import { rateLimit, LIMITS } from "@/lib/rate-limit"

export async function GET(request: Request) {
  const limited = rateLimit(request, "app-version", LIMITS.appVersion.limit, LIMITS.appVersion.windowMs)
  if (limited) return limited
  const report = await appStoresReport().catch(() => null)
  const body: AppVersions = {
    ios: { live: normalVersion(report?.appStore.live?.version), url: `itms-apps://apps.apple.com/app/id${APP_STORE_ID}` },
    android: { live: normalVersion(report?.googlePlay.live?.version), url: PLAY_STORE_URL.replace("https://play.google.com/store/apps/", "market://") },
    minimum: normalVersion(process.env.APP_MIN_VERSION),
  }
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400" } })
}
