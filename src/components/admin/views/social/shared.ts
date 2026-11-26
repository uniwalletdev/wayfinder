// Labels, formatting and types shared by the Social pages of the back office.
import type { SocialPost, VisitCount, WeekSummary } from "@/lib/social/posts"
import type { Settings, PlatformResult } from "@/lib/social/autopost"
import type { ProviderStatus } from "@/lib/social/connections"

export type { SocialPost, VisitCount, WeekSummary, Settings, PlatformResult, ProviderStatus }

export interface Run {
  number: number
  status: string
  conclusion: string | null
  createdAt: string
  url: string
}

export interface SocialData {
  weeks: WeekSummary[]
  week: string | null
  posts: SocialPost[]
  visits: VisitCount[]
  workflow: { canDispatch: boolean; url: string; runs: Run[]; error?: string }
}

export interface SettingsData {
  settings: Settings
  accounts: ProviderStatus[]
  // SOCIAL_SECRET is set on the host.
  secret: boolean
  // Where this site runs: settings added on the host reach it with the next deployment.
  deployment?: { host: string; environment: string | null; commit: string | null; id: string | null }
}

// The platforms that can be posted to from here now.
export const connectedPlatforms = (d: SettingsData | null) =>
  new Set(d && d.secret ? d.accounts.flatMap((a) => a.ready) : [])

export const FORMAT_LABELS: Record<string, string> = {
  demo: "Demo video",
  "where-is": "Hospital guide",
  "first-visit": "First visit",
  "step-free": "Step-free",
  "for-hospitals": "For hospitals",
  "ask-ai": "Ask AI",
  "whats-new": "What's new",
  quiz: "Quiz",
  "ai-video": "ChatGPT video",
  "map-next": "Map next?",
  "sunday-verse": "Sunday verse",
  promo: "Promo image",
  "news-video": "News video",
}

export const PLATFORM_LABELS: Record<string, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  facebook: "Facebook",
  linkedin: "LinkedIn",
}

export const PLATFORM_SHORT: Record<string, string> = { instagram: "IG", tiktok: "TT", youtube: "YT", facebook: "FB", linkedin: "in" }

// Each platform's caption limit, for the counter under the caption.
export const CAPTION_LIMITS: Record<string, number> = { instagram: 2200, tiktok: 2200, youtube: 5000, facebook: 63206, linkedin: 3000 }

export type Tone = "neutral" | "primary" | "green" | "teal" | "amber" | "red"

export const STATUS: Record<string, { label: string; tone: Tone; order: number }> = {
  "needs-review": { label: "To review", tone: "amber", order: 0 },
  blocked: { label: "Blocked", tone: "red", order: 1 },
  approved: { label: "Approved", tone: "green", order: 2 },
  // Shown, not stored: approved but more than a day past its time.
  missed: { label: "Missed", tone: "amber", order: 2 },
  published: { label: "Published", tone: "teal", order: 3 },
  rejected: { label: "Rejected", tone: "neutral", order: 4 },
}

export const MODE_LABELS: Record<Settings["mode"], { label: string; short: string }> = {
  manual: { label: "Manual", short: "Manual posting" },
  auto: { label: "Auto-post approved posts", short: "Auto-posting on" },
  autopilot: { label: "Autopilot", short: "Autopilot on" },
}

const TZ = "Europe/London"

export const fmtTime = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "—"

export const fmtDay = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(new Date(iso))

export const fmtWhen = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "Not scheduled"

// The day a post goes out, in the UK, as YYYY-MM-DD: what posts are grouped by.
export const ukDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso))

// "9 – 15 November 2026" for the week starting on a Monday.
export function weekRange(monday: string): string {
  const start = new Date(`${monday}T12:00:00Z`)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 6)
  const day = (d: Date) => d.getUTCDate()
  const month = (d: Date) => new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(d)
  const year = end.getUTCFullYear()
  return start.getUTCMonth() === end.getUTCMonth() ? `${day(start)} – ${day(end)} ${month(end)} ${year}` : `${day(start)} ${month(start)} – ${day(end)} ${month(end)} ${year}`
}

// "Demo video · Basildon University Hospital"; a post with no hospital is
// told apart by its own headline.
export const postTitle = (p: SocialPost) =>
  `${FORMAT_LABELS[p.format] ?? p.format} · ${p.hospital ? p.hospital.name : (p.slides[0]?.title ?? p.id)}`

export const mediaUrl = (p: SocialPost, name: string, download = false) =>
  `/api/admin/social/media/${encodeURIComponent(p.id)}/${encodeURIComponent(name)}${download ? "?download=1" : ""}`

export const videoOf = (p: SocialPost) => p.media.find((m) => m.name === "video.mp4")
// The slides as drawn (PNG); the JPEG copies are what Instagram is sent.
export const slidesOf = (p: SocialPost) =>
  p.media.filter((m) => /^slide-\d+\.png$/.test(m.name)).sort((a, b) => Number(a.name.match(/\d+/)?.[0]) - Number(b.name.match(/\d+/)?.[0]))
export const coverOf = (p: SocialPost) => p.media.find((m) => m.name === "card-1.png") ?? slidesOf(p)[0]

// How far automatic posting got with a post, in a few words.
export function publishingSummary(p: SocialPost): { text: string; tone: Tone } | null {
  const sent = p.platforms.filter((x) => p.publishResults[x]?.ok).length
  const failed = p.platforms.filter((x) => p.publishResults[x] && !p.publishResults[x].ok)
  if (failed.length) return { text: `Failed on ${failed.map((f) => PLATFORM_LABELS[f] ?? f).join(", ")}`, tone: "red" }
  if (sent && sent < p.platforms.length) return { text: `Posted to ${sent} of ${p.platforms.length}`, tone: "amber" }
  return null
}

export function nextMonday(): string {
  const d = new Date()
  const u = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  u.setUTCDate(u.getUTCDate() + ((8 - u.getUTCDay()) % 7 || 7))
  return u.toISOString().slice(0, 10)
}
