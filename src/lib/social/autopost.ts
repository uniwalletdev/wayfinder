// Automatic posting: what goes out, when, and where. Pure, so the dispatcher,
// the back office and the tests agree. The sending itself is publisher.ts.
//
// Three modes, chosen in the back office (Social, Settings):
//   manual     nothing is sent; approved posts are exported to a scheduler
//   auto       an approved post goes out by itself at its time
//   autopilot  as auto, and a draft whose checks found nothing at all is
//              approved by itself when its time comes. A draft with any
//              warning still waits for a person; a blocked one never goes.
//
// A post more than a day past its time is not sent late: a Monday lunchtime
// post appearing on Wednesday reads as a mistake. Each platform is tried up
// to three times; what failed is shown in the back office with a retry.

import { createHmac, timingSafeEqual } from "node:crypto"
import { SOCIAL_PLATFORMS, type SocialPlatform } from "./campaign"
import type { Check } from "./checks"
import type { PostStatus } from "./status"

export const MODES = ["manual", "auto", "autopilot"] as const
export type Mode = (typeof MODES)[number]

export interface Settings {
  mode: Mode
  // Platforms automatic posting sends to; the others are left to a person.
  platforms: SocialPlatform[]
}

export const DEFAULT_SETTINGS: Settings = { mode: "manual", platforms: [...SOCIAL_PLATFORMS] }

export function parseSettings(raw: unknown): Settings | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (!(MODES as readonly string[]).includes(r.mode as string)) return null
  if (!Array.isArray(r.platforms) || r.platforms.some((p) => !(SOCIAL_PLATFORMS as readonly string[]).includes(p))) return null
  return { mode: r.mode as Mode, platforms: SOCIAL_PLATFORMS.filter((p) => (r.platforms as string[]).includes(p)) }
}

export const MAX_ATTEMPTS = 3
export const LATE_LIMIT_MS = 24 * 60 * 60 * 1000

export interface PlatformResult {
  ok: boolean
  id?: string
  url?: string
  error?: string
  at: string
}

export interface Postable {
  status: PostStatus
  platforms: string[]
  scheduledAt: string | null
  checks: Check[]
  decidedBy: string | null
  publishResults: Record<string, PlatformResult>
  publishAttempts: number
}

export type Plan =
  | { send: false; reason: "manual" | "not-due" | "too-late" | "not-approved" | "needs-a-person" | "done" | "gave-up" | "no-platforms" }
  | { send: true; approve: boolean; platforms: string[] }

// The platforms still to send to: the post's, that automatic posting covers,
// not yet sent.
export function remaining(post: Postable, settings: Settings): string[] {
  return post.platforms.filter((p) => (settings.platforms as string[]).includes(p) && !post.publishResults[p]?.ok)
}

export function plan(post: Postable, settings: Settings, now: Date): Plan {
  if (settings.mode === "manual") return { send: false, reason: "manual" }
  if (!post.scheduledAt || new Date(post.scheduledAt).getTime() > now.getTime()) return { send: false, reason: "not-due" }
  if (now.getTime() - new Date(post.scheduledAt).getTime() > LATE_LIMIT_MS) return { send: false, reason: "too-late" }
  let approve = false
  if (post.status === "needs-review") {
    if (settings.mode !== "autopilot") return { send: false, reason: "not-approved" }
    // Autopilot approves only what the checks found nothing in, and never a
    // post a person has already decided on and reopened.
    if (post.checks.length > 0 || post.decidedBy) return { send: false, reason: "needs-a-person" }
    approve = true
  } else if (post.status !== "approved") {
    return { send: false, reason: post.status === "published" ? "done" : "not-approved" }
  }
  const platforms = remaining(post, settings)
  if (!platforms.length) return { send: false, reason: post.platforms.some((p) => post.publishResults[p]?.ok) ? "done" : "no-platforms" }
  if (post.publishAttempts >= MAX_ATTEMPTS) return { send: false, reason: "gave-up" }
  return { send: true, approve, platforms }
}

// Published once every platform the post is for has gone out (the ones
// automatic posting does not cover are a person's to post and mark).
export function allSent(post: Pick<Postable, "platforms" | "publishResults">): boolean {
  return post.platforms.every((p) => post.publishResults[p]?.ok)
}

// ---- the posting service (Ayrshare) ----------------------------------------

export interface MediaRef {
  name: string
  url: string
}

export interface PostRequestInput {
  format: string
  caption: string
  title: string
  media: MediaRef[]
}

// One platform's request. The video for a demo; the slides, in order, for
// everything else (a carousel where the platform has them). YouTube needs a
// title.
export function buildRequest(platform: string, p: PostRequestInput): Record<string, unknown> {
  const video = p.media.find((m) => m.name === "video.mp4")
  const slides = p.media
    .filter((m) => /^slide-\d+\.png$/.test(m.name))
    .sort((a, b) => Number(a.name.match(/\d+/)![0]) - Number(b.name.match(/\d+/)![0]))
    .slice(0, 10)
  const body: Record<string, unknown> = {
    post: p.caption,
    platforms: [platform],
    mediaUrls: video ? [video.url] : slides.map((m) => m.url),
  }
  if (video) body.isVideo = true
  if (platform === "youtube") body.youTubeOptions = { title: p.title.slice(0, 100), visibility: "public" }
  return body
}

// The service's answer for one platform: posted (with its id and link) or
// the reason it was not. Read loosely, since a failure can come back in more
// than one shape.
export function readResponse(platform: string, status: number, json: unknown, at: string): PlatformResult {
  const j = (json && typeof json === "object" ? json : {}) as Record<string, unknown>
  const ids = Array.isArray(j.postIds) ? (j.postIds as Record<string, unknown>[]) : []
  const mine = ids.find((x) => x.platform === platform) ?? (ids.length === 1 ? ids[0] : undefined)
  if (status >= 200 && status < 300 && j.status === "success" && (!mine || mine.status === undefined || mine.status === "success")) {
    return { ok: true, id: str(mine?.id) ?? str(j.id), url: str(mine?.postUrl), at }
  }
  const errors = Array.isArray(j.errors) ? (j.errors as Record<string, unknown>[]) : []
  const err = errors.find((e) => e.platform === platform) ?? errors[0]
  const message = str(err?.message) ?? str(j.message) ?? str(mine?.message) ?? `HTTP ${status}`
  return { ok: false, error: message.slice(0, 300), at }
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined)

// ---- public links to the media ---------------------------------------------

// The posting service fetches a post's images and video from the site, so
// they need a link that works without signing in: signed, and good for a
// while only. The key is derived from the service's own key, so there is
// nothing else to configure.
export function mediaSignature(postId: string, name: string, expires: number, key: string): string {
  return createHmac("sha256", createHmac("sha256", key).update("findway-social-media").digest())
    .update(`${postId}/${name}/${expires}`)
    .digest("base64url")
}

export function verifyMediaSignature(postId: string, name: string, expires: number, sig: string, key: string, now = Date.now()): boolean {
  if (!key || !Number.isFinite(expires) || expires * 1000 < now) return false
  const want = Buffer.from(mediaSignature(postId, name, expires, key))
  const got = Buffer.from(sig)
  return want.length === got.length && timingSafeEqual(want, got)
}

export function signedMediaUrl(site: string, postId: string, name: string, key: string, now = Date.now(), ttlMs = 3 * 24 * 60 * 60 * 1000): string {
  const expires = Math.floor((now + ttlMs) / 1000)
  const u = new URL(`/api/social/media/${encodeURIComponent(postId)}/${encodeURIComponent(name)}`, site)
  u.searchParams.set("expires", String(expires))
  u.searchParams.set("sig", mediaSignature(postId, name, expires, key))
  return u.toString()
}
