// One plan image of a visitor's photo map, for the reviewer in Map photos.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff } from "@/lib/backoffice/staff"
import { photoMapImage } from "@/lib/photo-maps"

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { response } = await requireStaff(request, "photomaps.view")
  if (response) return response
  const { id } = await params
  const index = Math.max(0, Math.min(3, Number(new URL(request.url).searchParams.get("i") ?? 0) || 0))
  if (!/^[0-9a-f-]{36}$/i.test(id) || !isDatabaseConfigured()) return new Response("Not found", { status: 404 })
  const img = await photoMapImage(id, index).catch(() => null)
  if (!img) return new Response("Not found", { status: 404 })
  return new Response(new Uint8Array(img.data), {
    headers: { "Content-Type": img.type, "Cache-Control": "private, max-age=3600", "Content-Security-Policy": "default-src 'none'" },
  })
}
