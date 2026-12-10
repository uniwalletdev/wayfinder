// The Growth page's numbers (src/lib/backoffice/growth.ts) for a period
// (?period=7d|30d|90d|12m|all, or ?period=custom&from=YYYY-MM-DD&to=YYYY-MM-DD;
// the last 30 days when none is given), the stores'
// ratings (src/lib/backoffice/stores.ts) and when the download reports were
// last fetched. Fetching them again, at most every six hours, starts after
// the answer is sent; POST does it now.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60
import { after } from "next/server"
import { requireStaff } from "@/lib/backoffice/staff"
import { isDatabaseConfigured } from "@/lib/db"
import { growth } from "@/lib/backoffice/growth"
import { syncStatus, syncStoreStats } from "@/lib/backoffice/store-stats"
import { appStoresReport } from "@/lib/backoffice/stores"
import { ok } from "@/lib/backoffice/http"

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "growth.view")
  if (response) return response
  if (!isDatabaseConfigured()) return ok({ database: false })
  after(() => syncStoreStats().catch((err) => console.warn("Store sync failed:", err instanceof Error ? err.message : err)))
  const q = new URL(request.url).searchParams
  const [data, sync, stores] = await Promise.all([growth({ period: q.get("period"), from: q.get("from"), to: q.get("to") }), syncStatus().catch(() => []), appStoresReport().catch(() => null)])
  return ok({
    database: true,
    ...data,
    sync,
    ratings: stores
      ? { appStore: stores.appStore.rating, googlePlay: stores.googlePlay.rating, iosLive: stores.appStore.live?.version ?? null, androidLive: stores.googlePlay.live?.version ?? null }
      : null,
  })
}

export async function POST(request: Request) {
  const { response } = await requireStaff(request, "growth.view")
  if (response) return response
  if (!isDatabaseConfigured()) return ok({ ok: false })
  await syncStoreStats(true)
  return ok({ ok: true, sync: await syncStatus() })
}
