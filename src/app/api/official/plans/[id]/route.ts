// A floor plan a hospital uploaded to its Official map. Plans never change
// once uploaded (a new upload is a new id), so cached for long.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured } from "@/lib/db"
import { getPlanImage } from "@/lib/billing/map-edits"

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isDatabaseConfigured()) return new Response("Not found", { status: 404 })
  const plan = await getPlanImage(id).catch(() => null)
  if (!plan) return new Response("Not found", { status: 404 })
  return new Response(new Uint8Array(plan.data), {
    headers: {
      "Content-Type": plan.type,
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      "Content-Security-Policy": "default-src 'none'",
    },
  })
}
