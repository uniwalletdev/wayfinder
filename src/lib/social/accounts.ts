// Findway's own social accounts, connected straight to each platform's free
// API: what each one needs, the links that start connecting it, and how its
// tokens are kept. Pure (no I/O), so the routes, the publishers and the tests
// agree. The connecting and posting themselves are connections.ts and
// platforms/*.ts.
//
// One secret, SOCIAL_SECRET, does three jobs: the 15-minute posting check
// presents it, the stored tokens are encrypted with a key made from it, and
// the media links the platforms fetch are signed with another.

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import type { SocialPlatform } from "./campaign"

export const PROVIDERS = ["meta", "youtube", "linkedin", "tiktok"] as const
export type Provider = (typeof PROVIDERS)[number]
export const isProvider = (s: unknown): s is Provider => typeof s === "string" && (PROVIDERS as readonly string[]).includes(s)

export interface ProviderInfo {
  name: string
  // The platforms one connection posts to: Meta's covers Instagram and the
  // Facebook Page.
  platforms: SocialPlatform[]
  // Environment variables the app needs: [client id, client secret].
  env: [string, string]
  // Where the app is made.
  console: string
}

export const PROVIDER_INFO: Record<Provider, ProviderInfo> = {
  meta: { name: "Instagram and Facebook", platforms: ["instagram", "facebook"], env: ["META_APP_ID", "META_APP_SECRET"], console: "https://developers.facebook.com/apps" },
  youtube: { name: "YouTube", platforms: ["youtube"], env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], console: "https://console.cloud.google.com/apis/credentials" },
  linkedin: { name: "LinkedIn", platforms: ["linkedin"], env: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"], console: "https://www.linkedin.com/developers/apps" },
  tiktok: { name: "TikTok", platforms: ["tiktok"], env: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"], console: "https://developers.tiktok.com/apps" },
}

export const providerOf = (platform: string): Provider | null =>
  (PROVIDERS.find((p) => (PROVIDER_INFO[p].platforms as string[]).includes(platform)) as Provider | undefined) ?? null

// ---- where each API lives --------------------------------------------------

const HOSTS = {
  graph: "https://graph.facebook.com",
  // Meta asks for videos to be handed to this host.
  graphVideo: "https://graph-video.facebook.com",
  facebook: "https://www.facebook.com",
  googleAuth: "https://accounts.google.com",
  googleToken: "https://oauth2.googleapis.com",
  google: "https://www.googleapis.com",
  linkedinAuth: "https://www.linkedin.com",
  linkedin: "https://api.linkedin.com",
  tiktokAuth: "https://www.tiktok.com",
  tiktok: "https://open.tiktokapis.com",
} as const
export type Host = keyof typeof HOSTS

// SOCIAL_TEST_API points every platform at one stand-in server, for the
// end-to-end test. Never in a production build.
export function host(name: Host, env: Record<string, string | undefined> = process.env): string {
  const test = env.NODE_ENV !== "production" ? env.SOCIAL_TEST_API?.trim() : ""
  return test ? `${test.replace(/\/+$/, "")}/${name}` : HOSTS[name]
}

export const GRAPH_VERSION = "v23.0"

// LinkedIn's API is versioned by month and keeps each version for a year: a
// version from two months ago is always live.
export function linkedinVersion(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1))
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

// Google's answer to cancelling a connection: done, or already cancelled or
// expired, which comes to the same thing.
export const revoked = (status: number, body: string) => status === 200 || (status === 400 && /invalid_token/.test(body))

// ---- connecting ------------------------------------------------------------

export const redirectUri = (site: string, provider: Provider) => `${site.replace(/\/+$/, "")}/api/admin/social/connect/${provider}/callback`

export const SCOPES: Record<Provider, string[]> = {
  meta: ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "business_management", "instagram_basic", "instagram_content_publish"],
  youtube: ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"],
  linkedin: ["openid", "profile", "w_member_social"],
  // video.upload sends drafts to the TikTok inbox; video.publish posts
  // directly, used only once TikTok has audited the app.
  tiktok: ["user.info.basic", "video.upload", "video.publish"],
}

// What Meta must have granted before a platform can be posted to. A sign-in
// can succeed with fewer (the app lacks a permission, or a box was unticked);
// Meta then refuses the post itself with "(#10) Requires ... permission".
export const META_REQUIRES: Record<"instagram" | "facebook", string[]> = {
  instagram: ["instagram_basic", "instagram_content_publish", "pages_show_list"],
  facebook: ["pages_manage_posts", "pages_show_list"],
}

// The permissions a platform still lacks; nothing when Meta's answer is not
// known (it could not be asked), so an unknown is never treated as missing.
export function missingPermissions(platform: string, granted: string[] | null | undefined): string[] {
  const need = META_REQUIRES[platform as keyof typeof META_REQUIRES]
  if (!need || !granted) return []
  return need.filter((p) => !granted.includes(p))
}

// Posting as a company Page needs LinkedIn's approval and its own scope.
export const linkedinScopes = (organisation: boolean) => (organisation ? [...SCOPES.linkedin, "w_organization_social"] : SCOPES.linkedin)

export function authorizeUrl(
  provider: Provider,
  o: { clientId: string; redirectUri: string; state: string; linkedinOrganisation?: boolean; metaConfigId?: string; env?: Record<string, string | undefined> },
): string {
  const h = (n: Host) => host(n, o.env)
  let u: URL
  switch (provider) {
    case "meta":
      u = new URL(`${h("facebook")}/${GRAPH_VERSION}/dialog/oauth`)
      u.searchParams.set("client_id", o.clientId)
      // Facebook Login for Business takes the permissions from a saved
      // configuration (config_id), and rejects a plain scope list with
      // "Invalid Scopes". Without a configuration, the list is sent as before.
      if (o.metaConfigId) u.searchParams.set("config_id", o.metaConfigId)
      else u.searchParams.set("scope", SCOPES.meta.join(","))
      u.searchParams.set("response_type", "code")
      break
    case "youtube":
      u = new URL(`${h("googleAuth")}/o/oauth2/v2/auth`)
      u.searchParams.set("client_id", o.clientId)
      u.searchParams.set("scope", SCOPES.youtube.join(" "))
      u.searchParams.set("response_type", "code")
      // A refresh token, every time: without it posting stops within the hour.
      // And always the account chooser, so a channel kept as a Brand Account
      // can be picked rather than the personal account signed in.
      u.searchParams.set("access_type", "offline")
      u.searchParams.set("prompt", "select_account consent")
      break
    case "linkedin":
      u = new URL(`${h("linkedinAuth")}/oauth/v2/authorization`)
      u.searchParams.set("client_id", o.clientId)
      u.searchParams.set("scope", linkedinScopes(!!o.linkedinOrganisation).join(" "))
      u.searchParams.set("response_type", "code")
      break
    case "tiktok":
      u = new URL(`${h("tiktokAuth")}/v2/auth/authorize/`)
      u.searchParams.set("client_key", o.clientId)
      u.searchParams.set("scope", SCOPES.tiktok.join(","))
      u.searchParams.set("response_type", "code")
      break
  }
  u.searchParams.set("redirect_uri", o.redirectUri)
  u.searchParams.set("state", o.state)
  return u.toString()
}

// The state that comes back from the platform must be the one this browser
// set off with, within ten minutes: kept in a signed, short-lived cookie.
export function newState(): string {
  return randomBytes(18).toString("base64url")
}

const sub = (secret: string, purpose: string) => createHmac("sha256", secret).update(`findway-social-${purpose}`).digest()

export function stateCookie(provider: Provider, state: string, secret: string, now = Date.now()): string {
  const body = `${provider}.${state}.${Math.floor(now / 1000) + 600}`
  return `${body}.${createHmac("sha256", sub(secret, "state")).update(body).digest("base64url")}`
}

export function checkState(cookie: string | undefined, provider: Provider, state: string | null, secret: string, now = Date.now()): boolean {
  if (!cookie || !state || !secret) return false
  const parts = cookie.split(".")
  if (parts.length !== 4) return false
  const [p, s, exp, mac] = parts
  const want = Buffer.from(createHmac("sha256", sub(secret, "state")).update(`${p}.${s}.${exp}`).digest("base64url"))
  const got = Buffer.from(mac)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false
  return p === provider && s === state && Number(exp) * 1000 > now
}

// ---- keeping tokens --------------------------------------------------------

// AES-256-GCM with a key made from SOCIAL_SECRET: the database alone does not
// give anyone the accounts.
export function seal(value: unknown, secret: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", sub(secret, "tokens"), iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()])
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".")
}

export function unseal<T>(sealed: string, secret: string): T | null {
  try {
    const [v, iv, tag, data] = sealed.split(".")
    if (v !== "v1") return null
    const d = createDecipheriv("aes-256-gcm", sub(secret, "tokens"), Buffer.from(iv, "base64url"))
    d.setAuthTag(Buffer.from(tag, "base64url"))
    return JSON.parse(Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8")) as T
  } catch {
    return null
  }
}

// The media signing key, kept apart from the token key.
export const mediaKey = (secret: string) => (secret ? createHash("sha256").update(sub(secret, "media")).digest("hex") : "")

export const SECRET_MIN = 32
export const secretOk = (s: string | undefined) => (s?.trim().length ?? 0) >= SECRET_MIN
