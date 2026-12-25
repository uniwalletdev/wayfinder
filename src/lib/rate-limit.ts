// Abuse protection for the endpoints that cost real money.
//
// /api/parse-plan sends an uploaded image to Claude's vision model, and
// /api/geocode and /api/directions both call Mapbox. All three were reachable by
// anyone who knew the URL, with no auth and no limit — so a trivial loop could
// run up an unbounded bill. REVIEW.md flagged this as high priority.
//
// ── What this is, and what it is NOT ────────────────────────────────────────
// This is an in-memory fixed window, per server instance. On Vercel that means
// it resets on cold start and is not shared between concurrent instances, so the
// effective limit under fan-out is (limit × instances). It genuinely stops the
// realistic threat — one script hammering one endpoint — but it is NOT a durable
// quota. If spend needs a hard ceiling, that wants Redis (Upstash) or the
// provider's own budget caps, which are the real backstop: set spend limits in
// the Anthropic and Mapbox consoles regardless of anything in this file.
//
// It fails OPEN. If anything here throws, the request is allowed through. A bug
// in rate limiting must never be what stops someone navigating a hospital.

interface Window {
  count: number
  resetAt: number
}

const buckets = new Map<string, Window>()

// Keep the map from growing without bound on a long-lived instance. Cheap: only
// runs when the map is already large, and only walks expired entries.
const MAX_KEYS = 10_000
function prune(now: number) {
  if (buckets.size < MAX_KEYS) return
  for (const [k, w] of buckets) if (w.resetAt <= now) buckets.delete(k)
}

/**
 * Identify the caller. Behind Vercel/Railway the client IP is the FIRST entry in
 * x-forwarded-for; the rest are proxies. Falls back to a shared bucket when no
 * header is present (local dev), which is fine — it only makes limiting stricter.
 */
export function callerKey(request: Request): string {
  const xff = request.headers.get("x-forwarded-for")
  if (xff) return xff.split(",")[0]!.trim()
  return request.headers.get("x-real-ip")?.trim() || "unknown"
}

/**
 * Fixed-window limiter. Returns null when the request may proceed, or a ready-to
 * -return 429 Response when it may not.
 *
 * @param scope  namespaces the bucket so one endpoint's traffic can't exhaust
 *               another's — "parse-plan" and "geocode" have very different costs
 */
export function rateLimit(
  request: Request,
  scope: string,
  limit: number,
  windowMs: number
): Response | null {
  try {
    const now = Date.now()
    prune(now)
    const key = `${scope}:${callerKey(request)}`
    const w = buckets.get(key)

    if (!w || w.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs })
      return null
    }
    if (w.count < limit) {
      w.count++
      return null
    }

    const retryAfter = Math.max(1, Math.ceil((w.resetAt - now) / 1000))
    return Response.json(
      { error: "rate_limited", message: "Too many requests. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    )
  } catch {
    // Fail open — see the header comment.
    return null
  }
}

// Per-endpoint budgets. Geocode and directions are on the normal navigation path
// and are set generously so a real person searching and re-routing never trips
// them; the LLM routes are deliberate, occasional mapping actions whose per-call
// cost is orders of magnitude higher, so they are much tighter.
export const LIMITS = {
  parsePlan: { limit: 10, windowMs: 60 * 60 * 1000 }, // 10/hour
  // A visitor's map from a photo of a hospital's wall map, for staff to
  // approve (src/lib/photo-maps.ts): a few a day is plenty for one person.
  photoMap: { limit: 6, windowMs: 24 * 60 * 60 * 1000 }, // 6/day
  readSign: { limit: 30, windowMs: 60 * 60 * 1000 }, // 30/hour
  // A phone asking whether the map photos it sent are on the map yet: once
  // when the app opens or comes back, so a few an hour is plenty.
  photoMapStatus: { limit: 30, windowMs: 60 * 60 * 1000 }, // 30/hour
  // Survey Mode calls this repeatedly while someone walks a building, so it
  // cannot be as tight as parse-plan without breaking the core mapping flow —
  // but each call is claude-opus-4-8 over 8 frames with adaptive thinking, so it
  // still needs a ceiling. Tune this if real mapping sessions hit it.
  survey: { limit: 20, windowMs: 60 * 60 * 1000 }, // 20/hour
  geocode: { limit: 60, windowMs: 60 * 1000 }, // 60/min
  // The worldwide hospital data: a country's list, a venue, and one request
  // per floor plan image, all cached at the edge after the first hit.
  world: { limit: 240, windowMs: 60 * 1000 }, // 240/min
  // One per visit from an AI assistant (src/app/api/ai-visits): a person
  // opens a few links a minute at most.
  aiVisits: { limit: 20, windowMs: 60 * 1000 }, // 20/min
  // Usage counts (src/app/api/usage): a page view, an open, a batch of
  // moments every few seconds while someone is guided.
  usage: { limit: 60, windowMs: 60 * 1000 }, // 60/min
  // The apps ask which version the stores have, once on opening.
  appVersion: { limit: 30, windowMs: 60 * 1000 }, // 30/min
  // The current banner (src/app/api/announcement), once on opening.
  announcement: { limit: 60, windowMs: 60 * 1000 }, // 60/min
  // A phone turning notifications on, off, or renewing its token.
  pushChoice: { limit: 30, windowMs: 60 * 60 * 1000 }, // 30/hour
  // Unsubscribing: generous, since a hospital shares one address and nobody
  // should be refused; the codes are random and cannot be guessed.
  unsubscribe: { limit: 60, windowMs: 60 * 1000 }, // 60/min
  directions: { limit: 60, windowMs: 60 * 1000 }, // 60/min
  // Street map tiles through the server (src/lib/basemap.ts). A screen of map
  // is a few dozen tiles and panning loads more, so this is generous; the CDN
  // answers repeat tiles without reaching it.
  basemap: { limit: 900, windowMs: 60 * 1000 }, // 900/min
  // Venue writes are unauthenticated, and POST /api/venues defaults to
  // visibility:"public" — so without a ceiling an anonymous loop can inject spam
  // straight into the directory every user sees. Generous enough for a real
  // mapper working through a site.
  venueCreate: { limit: 20, windowMs: 60 * 60 * 1000 }, // 20/hour
  venueWrite: { limit: 120, windowMs: 60 * 60 * 1000 }, // 120/hour
  // Reads a slice of a large local file rather than calling a paid upstream, so
  // this costs nothing per call — but it is unauthenticated and each response is
  // served from an in-process index, so a ceiling keeps a loop from pinning a
  // server instance. Generous: the map asks once per venue switch.
  footprints: { limit: 120, windowMs: 60 * 1000 }, // 120/min
  // CSP violation reports are written to the log and nothing else. A browser
  // on a page that trips the policy can send several per load, so allow a
  // burst; anything beyond that is a script, not a browser.
  cspReport: { limit: 30, windowMs: 60 * 1000 }, // 30/min
  // The passive-signal routes were the last unlimited writes. A walker's trail
  // recorder posts once per floor and once at the end; a search miss posts
  // once per settled query. Anything past this is a script.
  signals: { limit: 60, windowMs: 60 * 1000 }, // 60/min
  picks: { limit: 40, windowMs: 60 * 60 * 1000 }, // 40/hour
  searchMiss: { limit: 60, windowMs: 60 * 1000 }, // 60/min
  // Reports and support messages land in a person's inbox: a handful an hour
  // is plenty for someone with something to say, and keeps a script from
  // burying the real ones.
  feedback: { limit: 20, windowMs: 60 * 60 * 1000 }, // 20/hour
  // Back office password sign-in: enough for someone mistyping, far too few
  // to guess a 12-character password.
  backofficeLogin: { limit: 10, windowMs: 15 * 60 * 1000 }, // 10 per 15 min
  // Across-every-hospital search: read-only, from shipped data, but it ranks
  // several thousand rows per call.
  search: { limit: 120, windowMs: 60 * 1000 }, // 120/min
  // Hospital sign-up and account changes (/api/billing): each can call
  // Stripe, so a person clicking through is fine and a loop is not.
  billing: { limit: 60, windowMs: 60 * 60 * 1000 }, // 60/hour
  // Finding a hospital to list, as someone types.
  billingSearch: { limit: 120, windowMs: 60 * 1000 }, // 120/min
  // A hospital's staff editing its Official map: a person working through a
  // building makes a few hundred changes in an hour, not thousands.
  officialEdit: { limit: 600, windowMs: 60 * 60 * 1000 }, // 600/hour
  // Reading a hospital's edits: once each time its map is opened, cached at
  // the edge after that.
  officialRead: { limit: 240, windowMs: 60 * 1000 }, // 240/min
  // The MCP endpoint (the Findway app in ChatGPT): read-only, from shipped
  // data. Every ChatGPT user's questions arrive from OpenAI's servers, a few
  // addresses shared by everyone, so this is per those addresses, not per
  // person, and generous accordingly.
  mcp: { limit: 600, windowMs: 60 * 1000 }, // 600/min
  // Asking for a whole hospital's list of places (MCP list_places) is the one
  // MCP question that hands over a map's contents in one go, so it has its
  // own hourly ceiling; the per-minute one above would let a script walk
  // every hospital in minutes. Still per address, so set for many people's
  // questions arriving through the same AI provider.
  mcpList: { limit: 300, windowMs: 60 * 60 * 1000 }, // 300/hour
  // The worldwide data has a burst limit (world, above) for browsing a map;
  // this sustained one stops one address copying country after country.
  worldHour: { limit: 2000, windowMs: 60 * 60 * 1000 }, // 2000/hour
  // The floor plan images under /floorplans, checked in src/proxy.ts. A
  // hospital has a handful of floors and someone browsing opens several
  // hospitals; downloading every plan is a script.
  floorplans: { limit: 400, windowMs: 10 * 60 * 1000 }, // 400 per 10 min
  // Findway's own maps, for the apps (src/app/api/maps): fetched only when the
  // website's map differs from the app's, so a person needs a few; every map
  // in one go is a script.
  maps: { limit: 120, windowMs: 10 * 60 * 1000 }, // 120 per 10 min
} as const

// The worldwide data routes: the burst limit, then the sustained one.
export function limitWorld(request: Request): Response | null {
  return (
    rateLimit(request, "world", LIMITS.world.limit, LIMITS.world.windowMs) ??
    rateLimit(request, "world-hour", LIMITS.worldHour.limit, LIMITS.worldHour.windowMs)
  )
}

// ── Request body caps ───────────────────────────────────────────────────────
// `await request.json()` buffers the whole body before any validation runs, so
// an oversized POST is a memory-exhaustion vector regardless of how well the
// parsed value is then checked. App Router handlers have no default limit (the
// old Pages `api` routes had 1 MB), so each route must cap for itself.
//
// /api/signals established this pattern; these are the same idea applied
// uniformly. Read as text first, check the length, then parse.

// NOTE: Next.js 16 already imposes a GLOBAL 10 MB ceiling. When a proxy is
// active — and src/proxy.ts is, for Clerk — Next buffers the request body so it
// can be read twice, capping that buffer at `proxyClientMaxBodySize` (default
// 10 MB). Past that it silently truncates and logs a warning, so the handler
// sees malformed JSON rather than an oversized body. Every value here must
// therefore stay UNDER 10 MB to mean anything; a larger cap is dead code that
// turns a clean 413 into a confusing 400.
export const BODY_LIMITS = {
  // 8 frames of base64-encoded JPEG from a phone camera — roughly 3 MB in
  // practice, so this leaves headroom while staying below Next's 10 MB.
  survey: 8 * 1024 * 1024,
  // Up to MAX_WAYPOINTS (500) waypoint objects.
  waypoints: 512 * 1024,
  // A venue is a name, subtitle, category and a centre point.
  venue: 16 * 1024,
  // A venue key plus a search string.
  searchMiss: 8 * 1024,
  // A report or support message: 2,000 characters of text and a few fields.
  feedback: 16 * 1024,
  // A phone's notification token and two choices.
  pushChoice: 8 * 1024,
  // A delivery report from the email service.
  messageWebhook: 64 * 1024,
  // One or a handful of CSP violation reports.
  cspReport: 16 * 1024,
  // Up to MAX_TRAIL_POINTS (400) trail points plus their keys.
  signals: 64 * 1024,
  // A sign-up or account change: a few short fields.
  billing: 8 * 1024,
  // A hospital's logo, up to 100 KB, base64-encoded in a data URL.
  billingLogo: 160 * 1024,
  // A Stripe webhook event. Stripe's are a few kilobytes; an invoice with
  // many lines can be more.
  stripeWebhook: 512 * 1024,
  // Official map edits: up to 500 places, or a walked route of 2,000 points.
  officialEdit: 512 * 1024,
  // One floor plan image, up to 5 MB, base64-encoded in a data URL.
  officialPlan: 7 * 1024 * 1024,
  // Up to four plan images (each up to 5 MB as stored) and their places.
  photoMap: 12 * 1024 * 1024,
  readSign: 4 * 1024 * 1024,
  // A JSON-RPC message, or a small batch: a tool name and two short strings.
  mcp: 64 * 1024,
} as const

export type CappedBody<T> =
  | { ok: true; body: T }
  | { ok: false; reason: "too_large" | "bad_json" }

/**
 * Read and parse a JSON body, rejecting anything over `maxBytes` before parsing.
 * Returns a discriminated result rather than throwing or returning a Response,
 * so each route keeps its own error shape — they differ deliberately (some
 * return `{ ok: false }`, some `{ configured: true, error }`).
 */
export async function readCappedJson<T>(request: Request, maxBytes: number): Promise<CappedBody<T>> {
  let text: string
  try {
    text = await request.text()
  } catch {
    return { ok: false, reason: "bad_json" }
  }
  if (text.length > maxBytes) return { ok: false, reason: "too_large" }
  try {
    return { ok: true, body: JSON.parse(text) as T }
  } catch {
    return { ok: false, reason: "bad_json" }
  }
}
