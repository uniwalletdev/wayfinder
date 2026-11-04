import "server-only"
import { siteUrl } from "../site-url"
import { allSent, buildRequest, plan, readResponse, signedMediaUrl, type PlatformResult, type Settings } from "./autopost"
import { duePosts, getPost, getSettings, recordPublishing, type SocialPost } from "./posts"

// Sends social posts through Ayrshare, one service that is already approved
// to post to Instagram, TikTok, YouTube, Facebook and LinkedIn: connect the
// accounts in Ayrshare once, put its API key in AYRSHARE_API_KEY, and choose a
// mode in the back office. The rules for what goes out are autopost.ts.

const API = (process.env.AYRSHARE_API_URL?.trim() || "https://api.ayrshare.com/api").replace(/\/+$/, "")
const key = () => process.env.AYRSHARE_API_KEY?.trim() || ""

export const publisherConfigured = () => key().length > 0

const headers = () => ({ Authorization: `Bearer ${key()}`, "Content-Type": "application/json" })

export interface Connection {
  configured: boolean
  // The accounts connected in Ayrshare, when it says.
  accounts: string[] | null
  error?: string
}

export async function connection(): Promise<Connection> {
  if (!publisherConfigured()) return { configured: false, accounts: null }
  try {
    const res = await fetch(`${API}/user`, { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(10_000) })
    const j = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) return { configured: true, accounts: null, error: String(j.message ?? `Ayrshare answered ${res.status}`).slice(0, 200) }
    const accounts = Array.isArray(j.activeSocialAccounts) ? (j.activeSocialAccounts as unknown[]).map(String) : null
    return { configured: true, accounts }
  } catch (err) {
    return { configured: true, accounts: null, error: err instanceof Error ? err.message.slice(0, 200) : "unreachable" }
  }
}

function titleOf(p: SocialPost): string {
  if (p.demo && p.hospital) return `${p.demo.from} to ${p.demo.to} at ${p.hospital.name} | Findway`
  return `${p.slides[0]?.title ?? "Findway"} | Findway`
}

async function sendOne(p: SocialPost, platform: string): Promise<PlatformResult> {
  const at = new Date().toISOString()
  const site = siteUrl().origin
  const body = buildRequest(platform, {
    format: p.format,
    caption: p.captions[platform] ?? p.body,
    title: titleOf(p),
    media: p.media.map((m) => ({ name: m.name, url: signedMediaUrl(site, p.id, m.name, key()) })),
  })
  try {
    // A video can take a while to hand over.
    const res = await fetch(`${API}/post`, { method: "POST", headers: headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) })
    return readResponse(platform, res.status, await res.json().catch(() => null), at)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 300) : "unreachable", at }
  }
}

export interface SendReport {
  id: string
  sent: string[]
  failed: { platform: string; error: string }[]
  approved: boolean
  published: boolean
}

// Sends one post to the given platforms and records what happened.
export async function sendPost(p: SocialPost, platforms: string[], approve = false): Promise<SendReport> {
  const results = { ...p.publishResults }
  const report: SendReport = { id: p.id, sent: [], failed: [], approved: approve, published: false }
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
  checked: number
  reports: SendReport[]
  skipped: { id: string; reason: string }[]
  stoppedEarly: boolean
}

// Everything due: run every quarter of an hour (.github/workflows/social-publish.yml).
export async function dispatch(now = new Date(), budgetMs = 240_000): Promise<DispatchReport> {
  const settings = await getSettings()
  const out: DispatchReport = { mode: settings.mode, checked: 0, reports: [], skipped: [], stoppedEarly: false }
  if (settings.mode === "manual" || !publisherConfigured()) return out
  const started = Date.now()
  for (const p of await duePosts(now)) {
    out.checked++
    if (Date.now() - started > budgetMs) {
      out.stoppedEarly = true
      break
    }
    const decision = plan(p, settings, now)
    if (!decision.send) {
      out.skipped.push({ id: p.id, reason: decision.reason })
      continue
    }
    out.reports.push(await sendPost(p, decision.platforms, decision.approve))
  }
  return out
}

// "Post now" from the back office: an approved post, to every platform of
// its own not yet sent, whatever the mode and the time.
export async function postNow(id: string): Promise<SendReport | { error: string }> {
  if (!publisherConfigured()) return { error: "not_configured" }
  const p = await getPost(id)
  if (!p) return { error: "not_found" }
  if (p.status !== "approved") return { error: "not_approved" }
  const platforms = p.platforms.filter((x) => !p.publishResults[x]?.ok)
  if (!platforms.length) return { error: "already_sent" }
  return sendPost(p, platforms)
}
