// A social post's image or video, for staff: to look at in the back office
// and to download for the scheduler. Answers byte ranges, which a video
// player asks for.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff } from "@/lib/backoffice/staff"
import { getMedia } from "@/lib/social/posts"
import { parseRange } from "@/lib/social/range"
import { fail, failed } from "@/lib/backoffice/http"

const ID = /^[a-z0-9][a-z0-9-]{0,99}$/
const NAME = /^[a-z0-9-]{1,40}\.(png|jpg|mp4)$/

export async function GET(request: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
  const { response } = await requireStaff(request, "social.view")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const { id, name } = await params
  if (!ID.test(id) || !NAME.test(name)) return fail(404, "not_found")
  try {
    const whole = request.headers.get("range") ? null : await getMedia(id, name)
    if (whole) return file(whole.bytes, whole.contentType, whole.size, name, request)
    const head = await getMedia(id, name, { start: 0, end: 0 })
    if (!head) return fail(404, "not_found")
    const range = parseRange(request.headers.get("range"), head.size)
    if (!range) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${head.size}`, "Cache-Control": "private, no-store" } })
    }
    const part = await getMedia(id, name, range)
    if (!part) return fail(404, "not_found")
    return new Response(new Uint8Array(part.bytes), {
      status: 206,
      headers: {
        "Content-Type": part.contentType,
        "Content-Length": String(part.bytes.length),
        "Content-Range": `bytes ${range.start}-${range.start + part.bytes.length - 1}/${head.size}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
      },
    })
  } catch (err) {
    return failed("read a social media file", err)
  }
}

function file(bytes: Buffer, type: string, size: number, name: string, request: Request) {
  const download = new URL(request.url).searchParams.get("download") === "1"
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": type,
      "Content-Length": String(size),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      ...(download ? { "Content-Disposition": `attachment; filename="${name}"` } : {}),
    },
  })
}
