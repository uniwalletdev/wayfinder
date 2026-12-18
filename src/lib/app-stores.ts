// What the App Store and Google Play say about Findway's apps, in the shape
// the back office's App stores page shows: the version that is live, what is
// in review or rolling out, builds, ratings and recent reviews. Pure: the
// parsers take the stores' own JSON (src/lib/backoffice/stores.ts fetches it)
// so the tests can feed them recorded answers.

// The version the apps are built as, kept equal to MARKETING_VERSION in
// ios/App/App.xcodeproj/project.pbxproj and versionName in
// android/app/build.gradle (scripts/lib-test/app-stores.test.mjs checks).
export const APP_VERSION = "1.0.10"

export const BUNDLE_ID = "ai.findway.app"

export type Tone = "green" | "amber" | "red" | "primary" | "neutral"

export interface StoreRelease {
  version: string
  // Plain words: "Live", "In review", "Rolling out to 20%".
  status: string
  tone: Tone
  at?: string
  detail?: string
}

export interface StoreBuild {
  build: string
  version?: string
  status: string
  tone: Tone
  at?: string
}

export interface StoreReview {
  rating: number
  title?: string
  text: string
  at?: string
  version?: string
  territory?: string
}

export interface StoreSide {
  // Which sources answered; the page says what is missing and how to add it.
  sources: { name: string; ok: boolean; error?: string; setup?: string }[]
  url: string
  live: { version: string; at?: string; notes?: string } | null
  rating: { average: number; count: number; currentVersionAverage?: number } | null
  releases: StoreRelease[]
  builds: StoreBuild[]
  reviews: StoreReview[]
}

export interface AppStoresReport {
  checkedAt: string
  codeVersion: string
  appStore: StoreSide
  googlePlay: StoreSide
}

// ---- App Store: the public lookup (no sign-in) --------------------------------

export interface LookupResult {
  version: string
  releasedAt?: string
  notes?: string
  rating?: number
  ratingCount?: number
  currentVersionRating?: number
  url?: string
}

export function parseItunesLookup(json: unknown): LookupResult | null {
  const r = (json as { results?: Record<string, unknown>[] })?.results?.[0]
  if (!r || typeof r.version !== "string") return null
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined)
  return {
    version: r.version,
    releasedAt: typeof r.currentVersionReleaseDate === "string" ? r.currentVersionReleaseDate : undefined,
    notes: typeof r.releaseNotes === "string" ? r.releaseNotes : undefined,
    rating: num(r.averageUserRating),
    ratingCount: num(r.userRatingCount),
    currentVersionRating: num(r.averageUserRatingForCurrentVersion),
    url: typeof r.trackViewUrl === "string" ? r.trackViewUrl.split("?")[0] : undefined,
  }
}

// ---- App Store Connect -------------------------------------------------------

// appVersionState (and the older appStoreState) in plain words.
const ASC_STATES: Record<string, [string, Tone]> = {
  READY_FOR_SALE: ["Live", "green"],
  READY_FOR_DISTRIBUTION: ["Live", "green"],
  ACCEPTED: ["Approved", "green"],
  PENDING_DEVELOPER_RELEASE: ["Approved, waiting for release", "green"],
  PENDING_APPLE_RELEASE: ["Approved, releasing", "green"],
  PROCESSING_FOR_APP_STORE: ["Approved, publishing", "green"],
  PROCESSING_FOR_DISTRIBUTION: ["Approved, publishing", "green"],
  WAITING_FOR_REVIEW: ["Waiting for review", "primary"],
  IN_REVIEW: ["In review", "primary"],
  WAITING_FOR_EXPORT_COMPLIANCE: ["Waiting for export compliance", "amber"],
  PREPARE_FOR_SUBMISSION: ["Draft, not submitted", "neutral"],
  DEVELOPER_REJECTED: ["Withdrawn", "neutral"],
  REJECTED: ["Rejected", "red"],
  METADATA_REJECTED: ["Rejected (listing)", "red"],
  INVALID_BINARY: ["Rejected (build)", "red"],
  REPLACED_WITH_NEW_VERSION: ["Replaced", "neutral"],
  DEVELOPER_REMOVED_FROM_SALE: ["Removed from sale", "amber"],
  REMOVED_FROM_SALE: ["Removed from sale", "red"],
  NOT_APPLICABLE: ["—", "neutral"],
}

export function ascState(state: string | undefined): [string, Tone] {
  if (!state) return ["Unknown", "neutral"]
  return ASC_STATES[state] ?? [state.toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), "neutral"]
}

type JsonApi = { data?: { id?: string; attributes?: Record<string, unknown> }[] }

export function parseAscVersions(json: unknown): StoreRelease[] {
  return ((json as JsonApi)?.data ?? [])
    .map((d) => d.attributes ?? {})
    .filter((a) => typeof a.versionString === "string" && (a.platform === undefined || a.platform === "IOS"))
    .map((a) => {
      const [status, tone] = ascState((a.appVersionState as string | undefined) ?? (a.appStoreState as string | undefined))
      return { version: a.versionString as string, status, tone, at: typeof a.createdDate === "string" ? a.createdDate : undefined }
    })
}

const BUILD_STATES: Record<string, [string, Tone]> = {
  PROCESSING: ["Processing", "primary"],
  VALID: ["Ready", "green"],
  INVALID: ["Invalid", "red"],
  FAILED: ["Failed", "red"],
}

export function parseAscBuilds(json: unknown): StoreBuild[] {
  return ((json as JsonApi)?.data ?? [])
    .map((d) => d.attributes ?? {})
    .filter((a) => typeof a.version === "string")
    .map((a) => {
      const [status, tone] = BUILD_STATES[a.processingState as string] ?? [String(a.processingState ?? "Unknown"), "neutral" as Tone]
      return { build: a.version as string, status: a.expired === true ? "Expired" : status, tone: a.expired === true ? ("neutral" as Tone) : tone, at: typeof a.uploadedDate === "string" ? a.uploadedDate : undefined }
    })
}

export function parseAscReviews(json: unknown): StoreReview[] {
  return ((json as JsonApi)?.data ?? [])
    .map((d) => d.attributes ?? {})
    .filter((a) => typeof a.rating === "number")
    .map((a) => ({
      rating: a.rating as number,
      title: typeof a.title === "string" ? a.title : undefined,
      text: typeof a.body === "string" ? a.body : "",
      at: typeof a.createdDate === "string" ? a.createdDate : undefined,
      territory: typeof a.territory === "string" ? a.territory : undefined,
    }))
}

// ---- Google Play Developer API ----------------------------------------------

const TRACK_LABELS: Record<string, string> = { production: "Production", beta: "Open testing", alpha: "Closed testing", internal: "Internal testing" }
const TRACK_ORDER = ["production", "beta", "alpha", "internal"]

type PlayTrack = { track?: string; releases?: { name?: string; versionCodes?: string[]; status?: string; userFraction?: number }[] }

export function parsePlayTracks(json: unknown): StoreRelease[] {
  const tracks = ((json as { tracks?: PlayTrack[] })?.tracks ?? []).slice()
  tracks.sort((a, b) => (TRACK_ORDER.indexOf(a.track ?? "") + 1 || 99) - (TRACK_ORDER.indexOf(b.track ?? "") + 1 || 99))
  const out: StoreRelease[] = []
  for (const t of tracks) {
    const where = TRACK_LABELS[t.track ?? ""] ?? t.track ?? "Track"
    for (const r of t.releases ?? []) {
      const code = r.versionCodes?.length ? `build ${r.versionCodes.join(", ")}` : undefined
      let status: string
      let tone: Tone
      switch (r.status) {
        case "completed":
          ;[status, tone] = t.track === "production" ? ["Live", "green"] : [`Live in ${where.toLowerCase()}`, "green"]
          break
        case "inProgress":
          status = `Rolling out${r.userFraction ? ` to ${Math.round(r.userFraction * 100)}%` : ""}`
          tone = "primary"
          break
        case "draft":
          ;[status, tone] = ["Draft", "neutral"]
          break
        case "halted":
          ;[status, tone] = ["Halted", "red"]
          break
        default:
          ;[status, tone] = [r.status ?? "Unknown", "neutral"]
      }
      out.push({ version: r.name ?? code ?? "—", status, tone, detail: [where, code].filter(Boolean).join(" · ") })
    }
  }
  return out
}

type PlayReview = { comments?: { userComment?: { text?: string; starRating?: number; lastModified?: { seconds?: string | number }; appVersionName?: string; reviewerLanguage?: string } }[] }

export function parsePlayReviews(json: unknown): StoreReview[] {
  return ((json as { reviews?: PlayReview[] })?.reviews ?? [])
    .map((r) => r.comments?.find((c) => c.userComment)?.userComment)
    .filter((c): c is NonNullable<typeof c> => !!c && typeof c.starRating === "number")
    .map((c) => ({
      rating: c.starRating as number,
      text: (c.text ?? "").trim(),
      at: c.lastModified?.seconds ? new Date(Number(c.lastModified.seconds) * 1000).toISOString() : undefined,
      version: c.appVersionName,
      territory: c.reviewerLanguage,
    }))
}

// The live production version on Google Play, from its tracks.
export function playLive(releases: StoreRelease[]): string | null {
  return releases.find((r) => r.status === "Live")?.version ?? null
}

// The average of a list of reviews, for a store with no rating total (Google
// Play's API returns the last week's reviews, not the rating).
export function averageOf(reviews: StoreReview[]): { average: number; count: number } | null {
  if (!reviews.length) return null
  return { average: reviews.reduce((s, r) => s + r.rating, 0) / reviews.length, count: reviews.length }
}
