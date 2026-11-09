// Which social post sent a visitor, read off the link they followed, and the
// store links that carry it on to the App Store and Google Play. Pure: the
// proxy, the pages and the tests all use these.
//
// What is counted is the campaign named in the link and nothing about the
// person: no address, no device identifier, no cookie (see the privacy page).
// The stores report installs per campaign in their own consoles.

import { APP_STORE_ID, PLAY_STORE_URL } from "../store-links"

export const SOCIAL_PLATFORMS = ["instagram", "tiktok", "youtube", "facebook", "linkedin"] as const
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]

export const isPlatform = (s: unknown): s is SocialPlatform => typeof s === "string" && (SOCIAL_PLATFORMS as readonly string[]).includes(s)

// A post's id ("2026-11-09-demo-great-ormond-street-hospital"), or "bio" for
// the profile link.
const CAMPAIGN = /^[a-z0-9][a-z0-9-]{0,99}$/

export interface Campaign {
  source: SocialPlatform
  campaign: string
}

export function parseCampaign(params: URLSearchParams): Campaign | null {
  if (params.get("utm_medium") !== "social") return null
  const source = params.get("utm_source")
  const campaign = params.get("utm_campaign")?.toLowerCase() ?? ""
  if (!isPlatform(source) || !CAMPAIGN.test(campaign)) return null
  return { source, campaign }
}

// Link previews (the platforms fetch a link to draw its card), search engines
// and scripts are not visitors.
const NOT_A_PERSON =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|facebookcatalog|embedly|whatsapp|telegram|discord|skype|vkshare|pinterest|bitly|headless|lighthouse|curl|wget|python|node-fetch|go-http|okhttp|java\//i

export interface RequestInfo {
  method: string
  path: string
  userAgent: string | null
  // Sec-Fetch-Dest: "document" for a page someone opened.
  dest: string | null
  // Next's router prefetches links in view; those are not visits.
  prefetch: boolean
}

export function isCountableVisit(r: RequestInfo): boolean {
  if (r.method !== "GET") return false
  if (r.prefetch) return false
  if (r.dest && r.dest !== "document") return false
  if (!r.userAgent || NOT_A_PERSON.test(r.userAgent)) return false
  return !r.path.startsWith("/api/") && !r.path.startsWith("/admin")
}

// The page, without its query: "/hospitals/great-ormond-street-hospital".
export const visitPath = (path: string) => (path.split("?")[0] || "/").slice(0, 120)

// Google Play passes `referrer` to the Play Console's acquisition reports;
// the App Store reads `ct` (campaign) and `pt` (the provider token from App
// Store Connect, Payments and Financial Reports) into App Analytics. Without
// the provider token Apple ignores the campaign, so it is left off.
export function storeLinks(c: Campaign | null, providerToken = process.env.NEXT_PUBLIC_APP_STORE_PROVIDER_TOKEN?.trim() ?? "") {
  const play = new URL(PLAY_STORE_URL)
  const apple = new URL(`https://apps.apple.com/app/id${APP_STORE_ID}`)
  if (c) {
    play.searchParams.set("referrer", `utm_source=${c.source}&utm_medium=social&utm_campaign=${c.campaign}`)
    if (providerToken) {
      apple.searchParams.set("pt", providerToken)
      apple.searchParams.set("ct", `${c.source}-${c.campaign}`.slice(0, 40))
      apple.searchParams.set("mt", "8")
    }
  }
  return { play: play.toString(), apple: apple.toString() }
}

// A link on the link-in-bio page, carrying the platform and the post on, so
// the visit counts against the post it came from.
export function withCampaign(path: string, c: Campaign): string {
  const [p, q = ""] = path.split("?")
  const params = new URLSearchParams(q)
  params.set("utm_source", c.source)
  params.set("utm_medium", "social")
  params.set("utm_campaign", c.campaign)
  return `${p}?${params}`
}

// The profile link to put in each platform's bio.
export const bioLink = (site: string, source: SocialPlatform) => `${site.replace(/\/$/, "")}/links?utm_source=${source}&utm_medium=social&utm_campaign=bio`
