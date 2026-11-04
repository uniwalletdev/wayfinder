import "server-only"
import { host, linkedinVersion } from "../accounts"
import { json, linkedinAccess, PlatformError } from "../connections"
import { linkedinContent, linkedinPost, pickMedia, slices } from "../payload"
import { now, type PublishInput } from "./types"
import type { PlatformResult } from "../autopost"

// LinkedIn, as the company Page (LINKEDIN_ORGANIZATION_ID, once LinkedIn has
// approved the app for it) or as the person who connected. Images and video
// are uploaded first, then the post refers to them.

export async function publishLinkedIn(input: PublishInput): Promise<PlatformResult> {
  const t = await linkedinAccess()
  const api = `${host("linkedin")}/rest`
  const headers = {
    Authorization: `Bearer ${t.accessToken}`,
    "LinkedIn-Version": process.env.LINKEDIN_VERSION?.trim() || linkedinVersion(),
    "X-Restli-Protocol-Version": "2.0.0",
    "Content-Type": "application/json",
  }
  const call = async (path: string, body: unknown, what: string) =>
    json(await fetch(`${api}${path}`, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) }), what)
  const put = async (url: string, bytes: Buffer, what: string) => {
    const r = await fetch(url, { method: "PUT", headers: { Authorization: headers.Authorization, "Content-Type": "application/octet-stream" }, body: new Uint8Array(bytes), signal: AbortSignal.timeout(120_000) })
    if (!r.ok) throw new PlatformError(`${what}: HTTP ${r.status}`)
    return r
  }

  const { video, images } = pickMedia(input.media.map((m) => m.name))
  const ids: string[] = []
  if (video) {
    const file = input.media.find((m) => m.name === video)!
    const bytes = await file.bytes()
    const init = (await call("/videos?action=initializeUpload", { initializeUploadRequest: { owner: t.author, fileSizeBytes: bytes.length, uploadCaptions: false, uploadThumbnail: false } }, "LinkedIn video")).value as {
      video: string
      uploadToken?: string
      uploadInstructions: { uploadUrl: string; firstByte: number; lastByte: number }[]
    }
    const etags: string[] = []
    const parts = slices(init.uploadInstructions)
    for (const [i, [from, to]] of parts.entries()) {
      const r = await put(init.uploadInstructions[i].uploadUrl, bytes.subarray(from, to), "LinkedIn video upload")
      etags.push(r.headers.get("etag") ?? "")
    }
    await call("/videos?action=finalizeUpload", { finalizeUploadRequest: { video: init.video, uploadToken: init.uploadToken ?? "", uploadedPartIds: etags } }, "LinkedIn video")
    ids.push(init.video)
  } else {
    for (const name of images) {
      const file = input.media.find((m) => m.name === name)!
      const init = (await call("/images?action=initializeUpload", { initializeUploadRequest: { owner: t.author } }, "LinkedIn image")).value as { uploadUrl: string; image: string }
      await put(init.uploadUrl, await file.bytes(), "LinkedIn image upload")
      ids.push(init.image)
    }
  }
  const res = await fetch(`${api}/posts`, {
    method: "POST",
    headers,
    body: JSON.stringify(linkedinPost(t.author, input.caption, linkedinContent(video ? "video" : "image", ids, input.title))),
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) await json(res, "LinkedIn post")
  const urn = res.headers.get("x-restli-id") ?? ""
  return { ok: true, id: urn, url: urn ? `https://www.linkedin.com/feed/update/${urn}` : undefined, at: now() }
}
