import "server-only"
import { siteUrl } from "../site-url"
import { allSent, plan, signedMediaUrl, type PlatformResult, type Settings } from "./autopost"
import { mediaKey, secretOk } from "./accounts"
import { connectedPlatforms, PlatformError } from "./connections"
import { duePosts, getMedia, getPost, getSettings, recordPublishing, type SocialPost } from "./posts"
import { publishFacebook, publishInstagram } from "./platforms/meta"
import { publishYouTube } from "./platforms/youtube"
import { publishLinkedIn } from "./platforms/linkedin"
import { publishTikTok } from "./platforms/tiktok"
import type { Publish, PublishInput } from "./platforms/types"
import { explainError } from "./payload"

// Sends social posts straight to each platform's own free API, from the
// accounts connected in the back office (connections.ts). A platform that is
// not connected is left to a person: its posts wait for them to post and
// mark published. The rules for what goes out are autopost.ts.

const PUBLISHERS: Record<string, Publish> = {
  instagram: publishInstagram,
  facebook: publishFacebook,
  youtube: publishYouTube,
  linkedin: publishLinkedIn,
  tiktok: publishTikTok,
}

const secret = () => process.env.SOCIAL_SECRET?.trim() || ""
export const postingReady = () => secretOk(secret())

function titleOf(p: SocialPost): string {
  if (p.demo && p.hospital) return `${p.demo.to} at ${p.hospital.name}: directions from the entrance`
  return p.slides[0]?.title ?? "Findway"
}

// The address the platforms fetch media from. A site whose own address
// redirects (findway.ai to www.findway.ai) would send them a redirect, which
// TikTok does not follow and Meta not always: so the redirect is followed
// here once, within the same domain, and its target used.
let mediaOrigin: string | null = null
export async function publicOrigin(): Promise<string> {
  if (mediaOrigin) return mediaOrigin
  const site = siteUrl().origin
  mediaOrigin = site
  try {
    const r = await fetch(`${site}/robots.txt`, { redirect: "manual", signal: AbortSignal.timeout(5000), cache: "no-store" })
    const location = r.headers.get("location")
    if (r.status >= 300 && r.status < 400 && location) {
      const to = new URL(location, site)
      const root = (h: string) => h.replace(/^www\./, "")
      if (to.protocol === "https:" && root(to.hostname) === root(new URL(site).hostname)) mediaOrigin = to.origin
    }
  } catch {
    /* keep the configured address */
  }
  return mediaOrigin
}

function input(p: SocialPost, platform: string, site: string): PublishInput {
  const key = mediaKey(secret())
  return {
    postId: p.id,
    caption: p.captions[platform] ?? p.body,
    title: titleOf(p),
    aiMade: p.checks.some((c) => c.id === "ai-made"),
    media: p.media.map((m) => ({
      name: m.name,
      contentType: m.contentType,
      size: m.size,
      url: signedMediaUrl(site, p.id, m.name, key),
      bytes: async () => {
        const f = await getMedia(p.id, m.name)
        if (!f) throw new PlatformError(`${m.name} is missing`)
        return f.bytes
      },
    })),
  }
}

async function sendOne(p: SocialPost, platform: string): Promise<PlatformResult> {
  const at = new Date().toISOString()
  const publish = PUBLISHERS[platform]
  if (!publish) return { ok: false, error: `No publisher for ${platform}`, at }
  try {
    return await publish(input(p, platform, await publicOrigin()))
  } catch (err) {
    const message = err instanceof PlatformError ? err.message : err instanceof Error ? `${platform}: ${err.message}` : "failed"
    return { ok: false, error: explainError(platform, message).slice(0, 500), at }
  }
}

export interface SendReport {
  id: string
  sent: string[]
  failed: { platform: string; error: string }[]
  skipped: string[]
  approved: boolean
  published: boolean
}

// Sends one post to the given platforms and records what happened.
export async function sendPost(p: SocialPost, platforms: string[], approve = false, skipped: string[] = []): Promise<SendReport> {
  const results = { ...p.publishResults }
  const report: SendReport = { id: p.id, sent: [], failed: [], skipped, approved: approve, published: false }
  for (const platform of platforms) {
    const r = await sendOne(p, platform)
    results[platform] = r
    if (r.ok) report.sent.push(platform)
    else report.failed.push({ platform, error: r.error ?? "failed" })
  }
  report.published = allSent({ platforms: p.platforms, publishResults: results })
  await recordPublishing(p.id, { results, approvedBy: approve ? "Autopilot" : undefined, published: report.published, attempted: platforms.length > 0 })
  return report
}

export interface DispatchReport {
  mode: Settings["mode"]
  connected: string[]
  checked: number
  reports: SendReport[]
  skipped: { id: string; reason: string }[]
  stoppedEarly: boolean
}

// Everything due: run every quarter of an hour (.github/workflows/social-publish.yml).
export async function dispatch(now = new Date(), budgetMs = 240_000): Promise<DispatchReport> {
  const settings = await getSettings()
  const connected = postingReady() ? await connectedPlatforms() : new Set<string>()
  const out: DispatchReport = { mode: settings.mode, connected: [...connected], checked: 0, reports: [], skipped: [], stoppedEarly: false }
  if (settings.mode === "manual" || !connected.size) return out
  // Automatic posting covers the platforms ticked in Settings that are connected.
  const effective: Settings = { ...settings, platforms: settings.platforms.filter((p) => connected.has(p)) }
  const started = Date.now()
  for (const p of await duePosts(now)) {
    out.checked++
    if (Date.now() - started > budgetMs) {
      out.stoppedEarly = true
      break
    }
    const decision = plan(p, effective, now)
    if (!decision.send) {
      out.skipped.push({ id: p.id, reason: decision.reason })
      continue
    }
    out.reports.push(await sendPost(p, decision.platforms, decision.approve))
  }
  return out
}

// "Post now" from the back office: an approved post, to every connected
// platform of its own not yet sent, whatever the mode and the time.
export async function postNow(id: string): Promise<SendReport | { error: string }> {
  if (!postingReady()) return { error: "no_secret" }
  const p = await getPost(id)
  if (!p) return { error: "not_found" }
  if (p.status !== "approved") return { error: "not_approved" }
  const connected = await connectedPlatforms()
  const unsent = p.platforms.filter((x) => !p.publishResults[x]?.ok)
  const platforms = unsent.filter((x) => connected.has(x))
  if (!unsent.length) return { error: "already_sent" }
  if (!platforms.length) return { error: "not_connected" }
  return sendPost(p, platforms, false, unsent.filter((x) => !connected.has(x)))
}
