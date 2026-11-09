// A social post's image or video for Instagram, Facebook and TikTok, which
// fetch it from here when they publish: only through a signed link that expires
// (src/lib/social/autopost.ts). Staff see the same files through
// /api/admin/social/media.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { getMedia } from "@/lib/social/posts"
import { parseRange } from "@/lib/social/range"
import { verifyMediaSignature } from "@/lib/social/autopost"
import { mediaKey } from "@/lib/social/accounts"

const ID = /^[a-z0-9][a-z0-9-]{0,99}$/
const NAME = /^[a-z0-9-]{1,40}\.(png|jpg|mp4)$/
const notFound = () => new Response("Not found", { status: 404 })

export async function GET(request: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
  const { id, name } = await params
  const url = new URL(request.url)
  const key = mediaKey(process.env.SOCIAL_SECRET?.trim() || "")
  if (!ID.test(id) || !NAME.test(name) || !isDatabaseConfigured()) return notFound()
  if (!verifyMediaSignature(id, name, Number(url.searchParams.get("expires")), url.searchParams.get("sig") ?? "", key)) return notFound()
  const head = await getMedia(id, name, { start: 0, end: 0 })
  if (!head) return notFound()
  const range = parseRange(request.headers.get("range"), head.size, 8 * 1024 * 1024)
  const part = range ? await getMedia(id, name, range) : await getMedia(id, name)
  if (!part) return notFound()
  const headers: Record<string, string> = {
    "Content-Type": part.contentType,
    "Content-Length": String(part.bytes.length),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "X-Robots-Tag": "noindex",
  }
  if (range) headers["Content-Range"] = `bytes ${range.start}-${range.start + part.bytes.length - 1}/${head.size}`
  return new Response(new Uint8Array(part.bytes), { status: range ? 206 : 200, headers })
}
