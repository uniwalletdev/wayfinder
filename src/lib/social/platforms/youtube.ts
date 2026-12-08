import "server-only"
import { host } from "../accounts"
import { json, youtubeAccess, PlatformError } from "../connections"
import { pickMedia, youtubeMetadata } from "../payload"
import { now, type PublishInput } from "./types"
import type { PlatformResult } from "../autopost"

// YouTube Shorts, uploaded with the YouTube Data API (free: about six
// uploads a day). Until Google has reviewed the app, YouTube keeps the
// uploads private: the result says so, and one click in YouTube Studio makes
// each public.

export async function publishYouTube(input: PublishInput): Promise<PlatformResult> {
  const { video } = pickMedia(input.media.map((m) => m.name))
  if (!video) throw new PlatformError("YouTube needs a video")
  const file = input.media.find((m) => m.name === video)!
  const token = await youtubeAccess()
  const wanted = process.env.YOUTUBE_PRIVACY?.trim() || "public"
  const init = await fetch(`${host("google")}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(file.size),
      "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify(youtubeMetadata(input.title, input.caption, wanted, input.aiMade)),
    signal: AbortSignal.timeout(30_000),
  })
  if (!init.ok) await json(init, "YouTube upload")
  const location = init.headers.get("location")
  if (!location) throw new PlatformError("YouTube did not say where to upload the video")
  const done = await json(
    await fetch(location, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "video/mp4" }, body: new Uint8Array(await file.bytes()), signal: AbortSignal.timeout(180_000) }),
    "YouTube upload",
  )
  const id = String(done.id)
  const privacy = (done.status as { privacyStatus?: string } | undefined)?.privacyStatus
  const note = privacy && privacy !== wanted ? "Uploaded as private: YouTube keeps an unreviewed app's uploads private. Make it public in YouTube Studio, or apply for Google's audit." : undefined
  return { ok: true, id, url: `https://youtube.com/shorts/${id}`, note, at: now() }
}
