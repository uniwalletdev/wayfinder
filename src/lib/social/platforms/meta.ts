import "server-only"
import { GRAPH_VERSION, host } from "../accounts"
import { json, form, get, tokens, PlatformError } from "../connections"
import { pickMedia } from "../payload"
import { now, wait, type PublishInput } from "./types"
import type { PlatformResult } from "../autopost"

// Instagram and the Facebook Page, through Meta's Graph API with the Page's
// own token (it does not expire). Instagram fetches media from the signed
// links; it takes JPEG images only and videos as Reels.

const g = () => `${host("graph")}/${GRAPH_VERSION}`
const post = async (url: string, fields: Record<string, string>, what: string) => json(await fetch(url, form(fields)), what)

async function account() {
  const t = await tokens("meta")
  if (!t) throw new PlatformError("Instagram and Facebook are not connected")
  return t
}

// A container is ready once Meta has fetched and processed its media: a
// video can take a minute or two.
async function ready(id: string, token: string, maxMs = 150_000) {
  const until = Date.now() + maxMs
  for (;;) {
    const s = await json(await get(`${g()}/${id}?${new URLSearchParams({ fields: "status_code,status", access_token: token })}`), "Instagram media status")
    if (s.status_code === "FINISHED") return
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new PlatformError(`Instagram could not use the media: ${String(s.status ?? s.status_code)}`)
    if (Date.now() > until) throw new PlatformError("Instagram was still processing the video after two and a half minutes; it will be tried again")
    await wait(4000)
  }
}

export async function publishInstagram(input: PublishInput): Promise<PlatformResult> {
  const t = await account()
  if (!t.igUserId) throw new PlatformError("No Instagram account is linked to the Facebook Page: link @findwaymap to the Page, then connect again")
  const token = t.pageToken
  const base = `${g()}/${t.igUserId}`
  const { video, images } = pickMedia(input.media.map((m) => m.name))
  const url = (name: string) => input.media.find((m) => m.name === name)!.url
  let container: string
  if (video) {
    const c = await post(`${base}/media`, { media_type: "REELS", video_url: url(video), caption: input.caption, share_to_feed: "true", access_token: token }, "Instagram Reel")
    container = String(c.id)
  } else if (images.length === 1) {
    container = String((await post(`${base}/media`, { image_url: url(images[0]), caption: input.caption, access_token: token }, "Instagram image")).id)
  } else if (images.length > 1) {
    const children: string[] = []
    for (const name of images) children.push(String((await post(`${base}/media`, { image_url: url(name), is_carousel_item: "true", access_token: token }, "Instagram carousel image")).id))
    for (const id of children) await ready(id, token, 60_000)
    container = String((await post(`${base}/media`, { media_type: "CAROUSEL", children: children.join(","), caption: input.caption, access_token: token }, "Instagram carousel")).id)
  } else {
    throw new PlatformError("Instagram needs an image or a video")
  }
  await ready(container, token)
  // Meta can say a container is finished a moment before it will publish it
  // ("Media ID is not available"): wait and try again a few times.
  let published: Record<string, unknown> | null = null
  for (let attempt = 0; ; attempt++) {
    try {
      published = await post(`${base}/media_publish`, { creation_id: container, access_token: token }, "Instagram publish")
      break
    } catch (err) {
      const notYet = err instanceof Error && /not available|not ready|\(#9007\)|2207027/i.test(err.message)
      if (!notYet || attempt >= 4) throw err
      await wait(5000 * (attempt + 1))
    }
  }
  const id = String(published.id)
  const link = await get(`${g()}/${id}?${new URLSearchParams({ fields: "permalink", access_token: token })}`).then((r) => r.json()).catch(() => ({}))
  return { ok: true, id, url: (link as { permalink?: string }).permalink, at: now() }
}

export async function publishFacebook(input: PublishInput): Promise<PlatformResult> {
  const t = await account()
  const token = t.pageToken
  const { video, images } = pickMedia(input.media.map((m) => m.name))
  const url = (name: string) => input.media.find((m) => m.name === name)!.url
  if (video) {
    const v = await post(`${host("graphVideo")}/${GRAPH_VERSION}/${t.pageId}/videos`, { file_url: url(video), description: input.caption, access_token: token }, "Facebook video")
    return { ok: true, id: String(v.id), url: `https://www.facebook.com/${t.pageId}/videos/${v.id}`, at: now() }
  }
  // Each photo is uploaded unpublished, then posted together.
  const ids: string[] = []
  for (const name of images) ids.push(String((await post(`${g()}/${t.pageId}/photos`, { url: url(name), published: "false", access_token: token }, "Facebook photo")).id))
  const fields: Record<string, string> = { message: input.caption, access_token: token }
  ids.forEach((id, i) => (fields[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id })))
  const p = await post(`${g()}/${t.pageId}/feed`, fields, "Facebook post")
  return { ok: true, id: String(p.id), url: `https://www.facebook.com/${p.id}`, at: now() }
}
