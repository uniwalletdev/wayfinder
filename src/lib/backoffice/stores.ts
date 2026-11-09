import "server-only"
import {
  APP_VERSION,
  BUNDLE_ID,
  averageOf,
  parseAscBuilds,
  parseAscReviews,
  parseAscVersions,
  parseItunesLookup,
  parsePlayReviews,
  parsePlayTracks,
  playLive,
  type AppStoresReport,
  type StoreSide,
} from "../app-stores"
import { APP_STORE_ID, APP_STORE_URL, PLAY_STORE_URL } from "../store-links"
import { normalisePem, signJwt } from "../jwt"

// Fetches what the App Store and Google Play say about Findway for the back
// office (src/lib/app-stores.ts shapes it). Three sources, each optional:
//
//   App Store, public     itunes.apple.com/lookup: the live version, its date
//                         and notes, the rating. Needs nothing.
//   App Store Connect     versions in review, builds, recent reviews. Needs
//                         APP_STORE_CONNECT_KEY_ID, APP_STORE_CONNECT_ISSUER_ID
//                         and APP_STORE_CONNECT_KEY_P8: the same key the
//                         release workflow uses (GitHub secrets of those names).
//   Google Play           each track's release and status, last week's reviews.
//                         Needs PLAY_SERVICE_ACCOUNT_JSON, also as in GitHub.
//
// Answers are kept for ten minutes per instance; a source that fails says so
// rather than hiding the others.

const TTL_MS = 10 * 60_000
const TIMEOUT_MS = 10_000
let cache: { at: number; report: AppStoresReport } | null = null

export async function getJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new Error(`${res.status}${text ? `: ${text.slice(0, 140)}` : ""}`)
  }
  return res.status === 204 ? null : res.json()
}

const short = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 160)

// ---- App Store ---------------------------------------------------------------

export function ascCredentials(): { keyId: string; issuer: string; p8: string } | null {
  const keyId = process.env.APP_STORE_CONNECT_KEY_ID?.trim()
  const issuer = process.env.APP_STORE_CONNECT_ISSUER_ID?.trim()
  const p8 = process.env.APP_STORE_CONNECT_KEY_P8
  return keyId && issuer && p8?.trim() ? { keyId, issuer, p8 } : null
}

export function ascToken(keyId: string, issuer: string, p8: string): string {
  const now = Math.floor(Date.now() / 1000)
  return signJwt({ alg: "ES256", kid: keyId, typ: "JWT" }, { iss: issuer, iat: now, exp: now + 15 * 60, aud: "appstoreconnect-v1" }, normalisePem(p8), "ES256")
}

async function appStore(): Promise<StoreSide> {
  const side: StoreSide = { sources: [], url: APP_STORE_URL ?? `https://apps.apple.com/app/id${APP_STORE_ID}`, live: null, rating: null, releases: [], builds: [], reviews: [] }

  try {
    // GB first, the US as a fallback for a listing not yet in the UK store.
    let found = null
    for (const country of ["gb", "us"]) {
      found = parseItunesLookup(await getJson(`https://itunes.apple.com/lookup?id=${APP_STORE_ID}&country=${country}`))
      if (found) break
    }
    if (found) {
      side.live = { version: found.version, at: found.releasedAt, notes: found.notes }
      if (found.ratingCount) side.rating = { average: found.rating ?? 0, count: found.ratingCount, currentVersionAverage: found.currentVersionRating }
      if (found.url) side.url = found.url
    }
    side.sources.push({ name: "App Store listing", ok: true, ...(found ? {} : { error: "Not on sale yet" }) })
  } catch (err) {
    side.sources.push({ name: "App Store listing", ok: false, error: short(err) })
  }

  const keyId = process.env.APP_STORE_CONNECT_KEY_ID?.trim()
  const issuer = process.env.APP_STORE_CONNECT_ISSUER_ID?.trim()
  const p8 = process.env.APP_STORE_CONNECT_KEY_P8
  if (!keyId || !issuer || !p8?.trim()) {
    side.sources.push({ name: "App Store Connect", ok: false, setup: "APP_STORE_CONNECT_KEY_ID, APP_STORE_CONNECT_ISSUER_ID, APP_STORE_CONNECT_KEY_P8" })
    return side
  }
  try {
    const token = ascToken(keyId, issuer, p8)
    const api = (path: string) => getJson(`https://api.appstoreconnect.apple.com${path}`, { headers: { Authorization: `Bearer ${token}` } })
    const apps = (await api(`/v1/apps?filter[bundleId]=${BUNDLE_ID}&fields[apps]=name`)) as { data?: { id: string }[] }
    const appId = apps.data?.[0]?.id
    if (!appId) throw new Error(`No app with bundle id ${BUNDLE_ID}`)
    const [versions, builds, reviews] = await Promise.all([
      api(`/v1/apps/${appId}/appStoreVersions?limit=6&fields[appStoreVersions]=versionString,appVersionState,appStoreState,createdDate,platform`),
      api(`/v1/builds?filter[app]=${appId}&sort=-uploadedDate&limit=6&fields[builds]=version,uploadedDate,processingState,expired`),
      api(`/v1/apps/${appId}/customerReviews?sort=-createdDate&limit=6&fields[customerReviews]=rating,title,body,createdDate,territory`),
    ])
    side.releases = parseAscVersions(versions)
    side.builds = parseAscBuilds(builds)
    side.reviews = parseAscReviews(reviews)
    side.sources.push({ name: "App Store Connect", ok: true })
  } catch (err) {
    side.sources.push({ name: "App Store Connect", ok: false, error: short(err) })
  }
  return side
}

// ---- Google Play -------------------------------------------------------------

export type ServiceAccount = { client_email: string; private_key: string; token_uri?: string }

export async function googleToken(sa: ServiceAccount, scope = "https://www.googleapis.com/auth/androidpublisher"): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const aud = sa.token_uri || "https://oauth2.googleapis.com/token"
  const assertion = signJwt(
    { alg: "RS256", typ: "JWT" },
    { iss: sa.client_email, scope, aud, iat: now, exp: now + 3600 },
    normalisePem(sa.private_key),
    "RS256",
  )
  const res = (await getJson(aud, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  })) as { access_token?: string }
  if (!res.access_token) throw new Error("Google gave no access token")
  return res.access_token
}

async function googlePlay(): Promise<StoreSide> {
  const side: StoreSide = { sources: [], url: PLAY_STORE_URL, live: null, rating: null, releases: [], builds: [], reviews: [] }
  const raw = process.env.PLAY_SERVICE_ACCOUNT_JSON?.trim()
  if (!raw) {
    side.sources.push({ name: "Google Play Console", ok: false, setup: "PLAY_SERVICE_ACCOUNT_JSON" })
    return side
  }
  try {
    const sa = JSON.parse(raw) as { client_email: string; private_key: string; token_uri?: string }
    const token = await googleToken(sa)
    const auth = { Authorization: `Bearer ${token}` }
    const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${BUNDLE_ID}`
    // Tracks are read through an edit, which is then thrown away unchanged.
    const edit = (await getJson(`${base}/edits`, { method: "POST", headers: auth })) as { id?: string }
    let tracks: unknown
    try {
      tracks = await getJson(`${base}/edits/${edit.id}/tracks`, { headers: auth })
    } finally {
      if (edit.id) await fetch(`${base}/edits/${edit.id}`, { method: "DELETE", headers: auth, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => {})
    }
    side.releases = parsePlayTracks(tracks)
    const live = playLive(side.releases)
    if (live) side.live = { version: live }
    try {
      side.reviews = parsePlayReviews(await getJson(`${base}/reviews?maxResults=10`, { headers: auth }))
      const avg = averageOf(side.reviews)
      // Google's API has no rating total: this is the average of the last
      // week's reviews only, and the page says so.
      if (avg) side.rating = avg
    } catch {
      // Reviews need the "Reply to reviews" permission; the tracks still show.
    }
    side.sources.push({ name: "Google Play Console", ok: true })
  } catch (err) {
    side.sources.push({ name: "Google Play Console", ok: false, error: short(err) })
  }
  return side
}

export async function appStoresReport(fresh = false): Promise<AppStoresReport> {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.report
  const [ios, android] = await Promise.all([appStore(), googlePlay()])
  const report: AppStoresReport = { checkedAt: new Date().toISOString(), codeVersion: APP_VERSION, appStore: ios, googlePlay: android }
  cache = { at: Date.now(), report }
  return report
}
