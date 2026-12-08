import "server-only"
import { host } from "../accounts"
import { json, tiktokAccess, PlatformError } from "../connections"
import { pickMedia, tiktokPhotoTitle, tiktokPrivacy } from "../payload"
import { now, wait, type PublishInput } from "./types"
import type { PlatformResult } from "../autopost"

// TikTok's Content Posting API. Videos are uploaded from here; photo posts
// are fetched by TikTok from the signed links, which needs the site's domain
// verified in the TikTok app. Until the app passes TikTok's audit its posts
// are visible to their author only (SELF_ONLY); set TIKTOK_AUDITED=1 after.

export async function publishTikTok(input: PublishInput): Promise<PlatformResult> {
  const t = await tiktokAccess()
  const api = `${host("tiktok")}/v2/post/publish`
  const headers = { Authorization: `Bearer ${t.accessToken}`, "Content-Type": "application/json; charset=UTF-8" }
  const call = async (path: string, body: unknown, what: string) =>
    json(await fetch(`${api}${path}`, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) }), what)

  const creator = (await call("/creator_info/query/", {}, "TikTok account")).data as { privacy_level_options?: string[] }
  const privacy = tiktokPrivacy(creator?.privacy_level_options ?? [], process.env.TIKTOK_AUDITED?.trim() === "1")
  const { video, images } = pickMedia(input.media.map((m) => m.name))
  let publishId: string
  if (video) {
    const file = input.media.find((m) => m.name === video)!
    const bytes = await file.bytes()
    const init = (
      await call(
        "/video/init/",
        {
          post_info: {
            title: input.caption.slice(0, 2200),
            privacy_level: privacy,
            disable_duet: false,
            disable_comment: false,
            disable_stitch: false,
            // TikTok labels it "AI-generated".
            ...(input.aiMade ? { is_aigc: true } : {}),
          },
          source_info: { source: "FILE_UPLOAD", video_size: bytes.length, chunk_size: bytes.length, total_chunk_count: 1 },
        },
        "TikTok video",
      )
    ).data as { publish_id: string; upload_url: string }
    const up = await fetch(init.upload_url, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "Content-Range": `bytes 0-${bytes.length - 1}/${bytes.length}` },
      body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(120_000),
    })
    if (!up.ok) throw new PlatformError(`TikTok video upload: HTTP ${up.status}`)
    publishId = init.publish_id
  } else if (images.length) {
    const urls = images.map((n) => input.media.find((m) => m.name === n)!.url)
    try {
      publishId = String(
        ((
          await call(
            "/content/init/",
            {
              post_info: { title: tiktokPhotoTitle(input.caption), description: input.caption.slice(0, 4000), privacy_level: privacy, disable_comment: false, auto_add_music: true },
              source_info: { source: "PULL_FROM_URL", photo_cover_index: 0, photo_images: urls },
              post_mode: "DIRECT_POST",
              media_type: "PHOTO",
            },
            "TikTok photos",
          )
        ).data as { publish_id: string }).publish_id,
      )
    } catch (err) {
      if (err instanceof Error && /url_ownership_unverified|ownership/i.test(err.message)) {
        throw new PlatformError("TikTok needs the site's domain verified before it fetches photos: verify it under URL properties in the TikTok app")
      }
      throw err
    }
  } else {
    throw new PlatformError("TikTok needs a video or images")
  }

  // TikTok finishes in the background; wait a little for the outcome.
  const note = privacy === "SELF_ONLY" ? "Posted privately: TikTok shows an unaudited app's posts only to their author. Make it public in the TikTok app, or apply for TikTok's audit." : undefined
  for (let i = 0; i < 15; i++) {
    const s = (await call("/status/fetch/", { publish_id: publishId }, "TikTok status")).data as { status?: string; fail_reason?: string; publicaly_available_post_id?: (string | number)[] }
    if (s?.status === "FAILED") throw new PlatformError(`TikTok: ${s.fail_reason ?? "the post failed"}`)
    if (s?.status === "PUBLISH_COMPLETE") {
      const postId = s.publicaly_available_post_id?.[0]
      // A link needs the account's username, which takes another permission:
      // the post is found in the TikTok app.
      return { ok: true, id: postId ? String(postId) : publishId, note, at: now() }
    }
    await wait(4000)
  }
  return { ok: true, id: publishId, note: `${note ? `${note} ` : ""}TikTok was still processing it: check the app shortly.`, at: now() }
}
