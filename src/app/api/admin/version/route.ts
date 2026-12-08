// Which version of Findway the server is running, so a back office tab left
// open across a deploy can offer to reload (src/components/admin/AdminShell.tsx).
// Null where the host does not say (a local build).
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { requireStaff } from "@/lib/backoffice/staff"
import { ok } from "@/lib/backoffice/http"

export async function GET(request: Request) {
  const { response } = await requireStaff(request, "overview.view")
  if (response) return response
  return ok({ version: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.VERCEL_DEPLOYMENT_ID ?? null })
}
