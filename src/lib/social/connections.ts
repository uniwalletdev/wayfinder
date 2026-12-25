import "server-only"
import { query } from "../db"
import { siteUrl } from "../site-url"
import { GRAPH_VERSION, PROVIDERS, PROVIDER_INFO, host, missingPermissions, redirectUri, revoked, seal, secretOk, unseal, type Provider } from "./accounts"

// The accounts Findway posts from, connected in the back office (Social,
// Settings, Connect): the tokens each platform hands back, kept encrypted in
// social_settings, and refreshed here before they run out.

export interface MetaTokens {
  userToken: string
  pageId: string
  pageName: string
  pageToken: string
  igUserId: string | null
  igUsername: string | null
}
export interface YouTubeTokens {
  refreshToken: string
  accessToken?: string
  accessExpires?: number
  channelId: string
  channelTitle: string
}
export interface LinkedInTokens {
  accessToken: string
  expiresAt: number
  refreshToken?: string
  refreshExpiresAt?: number
  author: string
  authorName: string
}
export interface TikTokTokens {
  accessToken: string
  accessExpires: number
  refreshToken: string
  refreshExpires: number
  openId: string
  name: string
}
export interface TokensOf {
  meta: MetaTokens
  youtube: YouTubeTokens
  linkedin: LinkedInTokens
  tiktok: TikTokTokens
}

interface Stored {
  label: string
  connectedAt: string
  connectedBy: string
  // When the connection stops working unless renewed (LinkedIn without a
  // refresh token, TikTok after a year).
  expiresAt: string | null
  sealed: string
}

const secret = () => process.env.SOCIAL_SECRET?.trim() || ""
const env = (name: string) => process.env[name]?.trim() || ""
export const appConfigured = (p: Provider) => PROVIDER_INFO[p].env.every((n) => env(n).length > 0)

export interface ProviderStatus {
  provider: Provider
  name: string
  platforms: string[]
  // The platforms that can be posted to now: a connection can leave one out
  // (Instagram, when no account is linked to the Facebook Page).
  ready: string[]
  // Why a platform of this connection is not ready, in a sentence each.
  issues: string[]
  // The app's id and secret are set on the host.
  appReady: boolean
  missing: string[]
  connected: boolean
  label: string | null
  connectedAt: string | null
  connectedBy: string | null
  expiresAt: string | null
  // Within two weeks of needing a reconnect.
  expiresSoon: boolean
  // Something about the stored connection is wrong (the secret changed).
  problem: string | null
  redirectUri: string
  console: string
}

async function stored(p: Provider): Promise<Stored | null> {
  const { rows } = await query("select value from public.social_settings where key = $1", [`account:${p}`])
  return (rows[0]?.value as Stored) ?? null
}

export async function statuses(): Promise<ProviderStatus[]> {
  const { rows } = await query("select key, value from public.social_settings where key like 'account:%'")
  const byKey = new Map(rows.map((r) => [r.key as string, r.value as Stored]))
  const out: ProviderStatus[] = []
  for (const p of PROVIDERS) {
    const s = byKey.get(`account:${p}`) ?? null
    const readable = s && secretOk(secret()) ? unseal(s.sealed, secret()) !== null : false
    // Meta's sign-in can succeed without an Instagram account coming back
    // (none linked to the Page): only the Facebook Page can be posted to then.
    let ready: string[] = readable ? [...PROVIDER_INFO[p].platforms] : []
    const issues: string[] = []
    // LinkedIn's free product posts as the person who connected. Findway posts
    // as its company Page, so without LINKEDIN_ORGANIZATION_ID (set once
    // LinkedIn approves the Community Management API) nothing is posted there,
    // unless LINKEDIN_ALLOW_PERSONAL=1 says a personal profile is wanted.
    if (readable && p === "linkedin" && !env("LINKEDIN_ORGANIZATION_ID") && env("LINKEDIN_ALLOW_PERSONAL") !== "1") {
      ready = []
      issues.push(
        "LinkedIn: connected as a personal profile, so Findway will not post there. Request the Community Management API for the app; once LinkedIn approves it, set LINKEDIN_ORGANIZATION_ID to the company Page's number, redeploy and Reconnect.",
      )
    }
    if (readable && p === "meta") {
      const t = await tokens("meta")
      if (!t?.igUserId) {
        ready = ready.filter((x) => x !== "instagram")
        issues.push("Instagram: no Instagram account came back with this Page. Link @findwaymap to the Page, then Reconnect and tick it.")
      }
      // What Meta actually granted: a sign-in can succeed without the
      // posting permissions, and the post is refused later.
      const granted = t ? await grantedPermissions(t.userToken) : null
      for (const platform of ["instagram", "facebook"] as const) {
        const missing = missingPermissions(platform, granted)
        if (!missing.length || !ready.includes(platform)) continue
        ready = ready.filter((x) => x !== platform)
        issues.push(`${platform === "instagram" ? "Instagram" : "Facebook"}: Meta has not granted ${missing.join(", ")}.`)
      }
    }
    out.push({
      provider: p,
      name: PROVIDER_INFO[p].name,
      platforms: PROVIDER_INFO[p].platforms,
      ready,
      issues,
      appReady: appConfigured(p),
      missing: PROVIDER_INFO[p].env.filter((n) => !env(n)),
      connected: !!s && readable,
      label: s?.label ?? null,
      connectedAt: s?.connectedAt ?? null,
      connectedBy: s?.connectedBy ?? null,
      expiresAt: s?.expiresAt ?? null,
      expiresSoon: !!s?.expiresAt && new Date(s.expiresAt).getTime() - Date.now() < 14 * 864e5,
      problem: s && !readable ? "The stored connection cannot be read (SOCIAL_SECRET changed?). Connect again." : null,
      redirectUri: redirectUri(siteUrl().origin, p),
      console: PROVIDER_INFO[p].console,
    })
  }
  return out
}

// The permissions Meta granted the connected account, asked of Meta and kept
// for five minutes; null when Meta could not be asked.
const grantedCache = new Map<string, { at: number; granted: string[] | null }>()
export async function grantedPermissions(userToken: string): Promise<string[] | null> {
  const hit = grantedCache.get(userToken)
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.granted
  let granted: string[] | null = null
  try {
    const j = await json(await get(`${host("graph")}/${GRAPH_VERSION}/me/permissions?${new URLSearchParams({ access_token: userToken })}`), "Meta permissions")
    granted = ((j.data as { permission: string; status: string }[]) ?? []).filter((x) => x.status === "granted").map((x) => x.permission)
  } catch {
    granted = null
  }
  grantedCache.set(userToken, { at: Date.now(), granted })
  return granted
}

// The platforms that can be posted to now.
export async function connectedPlatforms(): Promise<Set<string>> {
  return new Set((await statuses()).flatMap((s) => s.ready))
}

export async function tokens<P extends Provider>(p: P): Promise<TokensOf[P] | null> {
  const s = await stored(p)
  return s && secretOk(secret()) ? unseal<TokensOf[P]>(s.sealed, secret()) : null
}

async function save<P extends Provider>(p: P, t: TokensOf[P], meta: { label: string; by: string; expiresAt: number | null; keepConnected?: Stored }) {
  const value: Stored = {
    label: meta.label,
    connectedAt: meta.keepConnected?.connectedAt ?? new Date().toISOString(),
    connectedBy: meta.keepConnected?.connectedBy ?? meta.by,
    expiresAt: meta.expiresAt ? new Date(meta.expiresAt).toISOString() : null,
    sealed: seal(t, secret()),
  }
  await query(
    `insert into public.social_settings (key, value, updated_by, updated_at) values ($1, $2, $3, now())
     on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
    [`account:${p}`, JSON.stringify(value), meta.by],
  )
}

// Forget a connection. YouTube's rules ask for its access to be cancelled at
// Google as well, not only forgotten here, so that is done first; the stored
// connection goes whether or not Google could be reached. Returns false when
// the access may still stand at Google.
export async function disconnect(p: Provider): Promise<boolean> {
  let cancelled = true
  if (p === "youtube" && (await stored("youtube"))) {
    const t = await tokens("youtube")
    cancelled = t ? await revokeGoogle(t.refreshToken) : false
  }
  await query("delete from public.social_settings where key = $1", [`account:${p}`])
  return cancelled
}

async function revokeGoogle(token: string): Promise<boolean> {
  try {
    const res = await fetch(`${host("googleToken")}/revoke`, form({ token }))
    return revoked(res.status, await res.text())
  } catch {
    return false
  }
}

// ---- HTTP helpers ----------------------------------------------------------

export class PlatformError extends Error {}

// A platform's JSON answer, or a PlatformError saying what went wrong. TikTok
// wraps every answer, good ones too, in an error object whose code is "ok".
export async function json(res: Response, what: string): Promise<Record<string, unknown>> {
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>
  const e0 = j.error as Record<string, unknown> | string | undefined
  const bad = !res.ok || (typeof e0 === "string" && e0.length > 0) || (!!e0 && typeof e0 === "object" && e0.code !== "ok")
  if (bad) {
    const e = j.error as Record<string, unknown> | string | undefined
    // TikTok's code ("unaudited_client_can_only_post_to_private_accounts")
    // says more than its message ("Please review our integration
    // guidelines"), so a text code goes first. Meta's are numbers, and its
    // message already carries them as "(#10)".
    const code = e && typeof e === "object" && typeof e.code === "string" && e.code !== "ok" ? `${e.code}: ` : ""
    const message =
      typeof e === "string" ? `${e}${j.error_description ? `: ${j.error_description}` : ""}` : `${code}${(e?.message as string) ?? (j.message as string) ?? `HTTP ${res.status}`}`
    throw new PlatformError(`${what}: ${String(message).slice(0, 240)}`)
  }
  return j
}

export const form = (o: Record<string, string>) => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(o).toString(),
  signal: AbortSignal.timeout(20_000),
})

export const get = (url: string, token?: string) => fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(20_000), cache: "no-store" })

// ---- finishing a connection ------------------------------------------------

export async function complete(p: Provider, code: string, by: string): Promise<string> {
  if (!secretOk(secret())) throw new PlatformError("Set SOCIAL_SECRET (32 characters or more) on the host first")
  const [id, sec] = PROVIDER_INFO[p].env.map(env)
  const redirect = redirectUri(siteUrl().origin, p)
  switch (p) {
    case "meta": {
      const g = `${host("graph")}/${GRAPH_VERSION}`
      const short = await json(await get(`${g}/oauth/access_token?${new URLSearchParams({ client_id: id, client_secret: sec, redirect_uri: redirect, code })}`), "Meta sign-in")
      const long = await json(
        await get(`${g}/oauth/access_token?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: id, client_secret: sec, fb_exchange_token: String(short.access_token) })}`),
        "Meta long-lived token",
      )
      const userToken = String(long.access_token)
      const pages = await json(await get(`${g}/me/accounts?${new URLSearchParams({ fields: "id,name,access_token,instagram_business_account{id,username}", access_token: userToken })}`), "Facebook Pages")
      const list = (pages.data as Record<string, unknown>[]) ?? []
      const wanted = env("META_PAGE_ID")
      const page = (wanted ? list.find((x) => x.id === wanted) : undefined) ?? list.find((x) => x.instagram_business_account) ?? list[0]
      if (!page) throw new PlatformError("No Facebook Page came back: tick the Findway Map Page when Facebook asks which Pages to share")
      const ig = page.instagram_business_account as { id?: string; username?: string } | undefined
      const t: MetaTokens = {
        userToken,
        pageId: String(page.id),
        pageName: String(page.name),
        pageToken: String(page.access_token),
        igUserId: ig?.id ?? null,
        igUsername: ig?.username ?? null,
      }
      const label = `${t.igUsername ? `@${t.igUsername} · ` : "No Instagram linked · "}${t.pageName} (Facebook)`
      await save("meta", t, { label, by, expiresAt: null })
      return label
    }
    case "youtube": {
      const tok = await json(await fetch(`${host("googleToken")}/token`, form({ code, client_id: id, client_secret: sec, redirect_uri: redirect, grant_type: "authorization_code" })), "Google sign-in")
      if (!tok.refresh_token) throw new PlatformError("Google gave no refresh token: remove Findway from your Google account's third-party access and connect again")
      const ch = await json(await get(`${host("google")}/youtube/v3/channels?part=snippet&mine=true`, String(tok.access_token)), "YouTube channel")
      const c = ((ch.items as Record<string, unknown>[]) ?? [])[0]
      if (!c)
        throw new PlatformError(
          "That Google account has no YouTube channel. If Findway's channel is a Brand Account, press Connect again and choose the channel itself (not your personal account) when Google asks; otherwise sign in with the account that owns the channel, or create the channel at youtube.com first",
        )
      const t: YouTubeTokens = {
        refreshToken: String(tok.refresh_token),
        accessToken: String(tok.access_token),
        accessExpires: Date.now() + Number(tok.expires_in ?? 3600) * 1000,
        channelId: String(c.id),
        channelTitle: String((c.snippet as Record<string, unknown>)?.title ?? c.id),
      }
      await save("youtube", t, { label: `${t.channelTitle} (YouTube)`, by, expiresAt: null })
      return t.channelTitle
    }
    case "linkedin": {
      const tok = await json(await fetch(`${host("linkedinAuth")}/oauth/v2/accessToken`, form({ grant_type: "authorization_code", code, redirect_uri: redirect, client_id: id, client_secret: sec })), "LinkedIn sign-in")
      const org = env("LINKEDIN_ORGANIZATION_ID")
      let author: string
      let authorName: string
      if (org) {
        author = `urn:li:organization:${org}`
        authorName = `Company Page ${org}`
      } else {
        const me = await json(await get(`${host("linkedin")}/v2/userinfo`, String(tok.access_token)), "LinkedIn profile")
        author = `urn:li:person:${me.sub}`
        authorName = String(me.name ?? "your profile")
      }
      const t: LinkedInTokens = {
        accessToken: String(tok.access_token),
        expiresAt: Date.now() + Number(tok.expires_in ?? 5184000) * 1000,
        refreshToken: tok.refresh_token ? String(tok.refresh_token) : undefined,
        refreshExpiresAt: tok.refresh_token_expires_in ? Date.now() + Number(tok.refresh_token_expires_in) * 1000 : undefined,
        author,
        authorName,
      }
      await save("linkedin", t, { label: `${authorName} (LinkedIn)`, by, expiresAt: t.refreshExpiresAt ?? t.expiresAt })
      return authorName
    }
    case "tiktok": {
      const tok = await json(await fetch(`${host("tiktok")}/v2/oauth/token/`, form({ client_key: id, client_secret: sec, code, grant_type: "authorization_code", redirect_uri: redirect })), "TikTok sign-in")
      const info = await json(await get(`${host("tiktok")}/v2/user/info/?fields=open_id,display_name`, String(tok.access_token)), "TikTok profile")
      const name = String(((info.data as Record<string, unknown>)?.user as Record<string, unknown>)?.display_name ?? "TikTok account")
      const t: TikTokTokens = {
        accessToken: String(tok.access_token),
        accessExpires: Date.now() + Number(tok.expires_in ?? 86400) * 1000,
        refreshToken: String(tok.refresh_token),
        refreshExpires: Date.now() + Number(tok.refresh_expires_in ?? 31536000) * 1000,
        openId: String(tok.open_id),
        name,
      }
      await save("tiktok", t, { label: `${name} (TikTok)`, by, expiresAt: t.refreshExpires })
      return name
    }
  }
}

// ---- fresh access tokens ---------------------------------------------------

const SOON = 5 * 60 * 1000

export async function youtubeAccess(): Promise<string> {
  const s = await stored("youtube")
  const t = await tokens("youtube")
  if (!s || !t) throw new PlatformError("YouTube is not connected")
  if (t.accessToken && (t.accessExpires ?? 0) > Date.now() + SOON) return t.accessToken
  const [id, sec] = PROVIDER_INFO.youtube.env.map(env)
  const tok = await json(await fetch(`${host("googleToken")}/token`, form({ client_id: id, client_secret: sec, refresh_token: t.refreshToken, grant_type: "refresh_token" })), "YouTube token")
  const next = { ...t, accessToken: String(tok.access_token), accessExpires: Date.now() + Number(tok.expires_in ?? 3600) * 1000 }
  await save("youtube", next, { label: s.label, by: s.connectedBy, expiresAt: null, keepConnected: s })
  return next.accessToken
}

export async function linkedinAccess(): Promise<LinkedInTokens> {
  const s = await stored("linkedin")
  const t = await tokens("linkedin")
  if (!s || !t) throw new PlatformError("LinkedIn is not connected")
  if (t.expiresAt > Date.now() + SOON) return t
  if (!t.refreshToken) throw new PlatformError("The LinkedIn connection has expired (every 60 days): press Connect again")
  const [id, sec] = PROVIDER_INFO.linkedin.env.map(env)
  const tok = await json(await fetch(`${host("linkedinAuth")}/oauth/v2/accessToken`, form({ grant_type: "refresh_token", refresh_token: t.refreshToken, client_id: id, client_secret: sec })), "LinkedIn token")
  const next: LinkedInTokens = {
    ...t,
    accessToken: String(tok.access_token),
    expiresAt: Date.now() + Number(tok.expires_in ?? 5184000) * 1000,
    refreshToken: tok.refresh_token ? String(tok.refresh_token) : t.refreshToken,
  }
  await save("linkedin", next, { label: s.label, by: s.connectedBy, expiresAt: next.refreshExpiresAt ?? next.expiresAt, keepConnected: s })
  return next
}

export async function tiktokAccess(): Promise<TikTokTokens> {
  const s = await stored("tiktok")
  const t = await tokens("tiktok")
  if (!s || !t) throw new PlatformError("TikTok is not connected")
  if (t.accessExpires > Date.now() + SOON) return t
  if (t.refreshExpires < Date.now()) throw new PlatformError("The TikTok connection has expired (after a year): press Connect again")
  const [id, sec] = PROVIDER_INFO.tiktok.env.map(env)
  const tok = await json(await fetch(`${host("tiktok")}/v2/oauth/token/`, form({ client_key: id, client_secret: sec, grant_type: "refresh_token", refresh_token: t.refreshToken })), "TikTok token")
  // TikTok may hand back a new refresh token: keep whichever is newest.
  const next: TikTokTokens = {
    ...t,
    accessToken: String(tok.access_token),
    accessExpires: Date.now() + Number(tok.expires_in ?? 86400) * 1000,
    refreshToken: tok.refresh_token ? String(tok.refresh_token) : t.refreshToken,
    refreshExpires: tok.refresh_expires_in ? Date.now() + Number(tok.refresh_expires_in) * 1000 : t.refreshExpires,
  }
  await save("tiktok", next, { label: s.label, by: s.connectedBy, expiresAt: next.refreshExpires, keepConnected: s })
  return next
}
