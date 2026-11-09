// Clerk auth wiring and the API's cross-origin policy. In Next.js 16 this file
// is "Proxy" — the rename of what earlier versions called Middleware (see
// node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md).
//
// Two deliberate choices about not breaking navigation:
//
// 1. Clerk is OPTIONAL. Without a publishable key this file is a pass-through,
//    exactly like the Mapbox and Anthropic integrations elsewhere in the app: a
//    deployment with no key quietly loses sign-in, it does not error. Findway
//    has always run with zero backend config (localStorage-only) and must keep
//    doing so.
//
// 2. `/navigate` is EXCLUDED from the matcher. That is the wayfinding route
//    people use inside a building, frequently with no signal. clerkMiddleware()
//    on its own does not protect anything — routes are only gated when you call
//    auth.protect() — but keeping the core journey off the auth path entirely
//    means a Clerk outage, an expired key or a misconfigured deployment can
//    never stop someone finding a ward. `/map` stays matched, because venue
//    ownership genuinely wants to know who you are.
//
// Both apply to Findway as a whole, not to any one venue: a single account
// spans every mapped place, and `/navigate` serves all of them.
//
// 3. The Android and iOS apps carry the interface and call /api from their own
//    origins: WKWebView's capacitor://localhost and Android's https://localhost.
//    Browsers treat that as cross-origin, so /api answers their preflights and
//    labels its responses for exactly those origins. Credentials are never
//    allowed through: nothing in the apps signs in, and reflecting an origin
//    with cookies would let any page served from someone's own localhost act as
//    the signed-in user. Without credentials the headers grant nothing a curl
//    command could not already do.
//
// 4. The floor plan images under /floorplans are rate limited here, per
//    address, so the whole set can't be copied in one sitting. That is the
//    only thing done to them.
//
// 5. A page opened from one of Findway's social posts (utm_medium=social in
//    the link) adds one to that post's count for the day, after the page has
//    been answered. Only the post and platform named in the link and the page
//    are kept: no address, no device, no cookie (src/lib/social/campaign.ts).

import { clerkMiddleware } from "@clerk/nextjs/server"
import { NextResponse, type NextFetchEvent, type NextMiddleware, type NextRequest } from "next/server"
import { LIMITS, rateLimit } from "@/lib/rate-limit"
import { isCountableVisit, parseCampaign, visitPath } from "@/lib/social/campaign"
import { isDatabaseConfigured } from "@/lib/db"

function countSocialVisit(req: NextRequest, event: NextFetchEvent) {
  if (!req.nextUrl.searchParams.has("utm_medium") || !isDatabaseConfigured()) return
  const campaign = parseCampaign(req.nextUrl.searchParams)
  if (!campaign) return
  const visit = {
    method: req.method,
    path: req.nextUrl.pathname,
    userAgent: req.headers.get("user-agent"),
    dest: req.headers.get("sec-fetch-dest"),
    prefetch: req.headers.has("next-router-prefetch") || req.headers.get("purpose") === "prefetch" || req.headers.get("sec-purpose")?.includes("prefetch") === true,
  }
  if (!isCountableVisit(visit)) return
  event.waitUntil(
    import("@/lib/social/posts")
      .then((m) => m.recordVisit(campaign, visitPath(visit.path)))
      .catch((err) => console.warn("Could not count a social visit:", err instanceof Error ? err.message : err)),
  )
}

const clerkEnabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY

const APP_ORIGINS = new Set(["capacitor://localhost", "https://localhost", "ionic://localhost"])

function appOrigin(req: NextRequest): string | null {
  const origin = req.headers.get("origin")
  return origin && APP_ORIGINS.has(origin) && req.nextUrl.pathname.startsWith("/api/") ? origin : null
}

function withCors(req: NextRequest, res: NextResponse): NextResponse {
  const origin = appOrigin(req)
  if (origin) {
    res.headers.set("Access-Control-Allow-Origin", origin)
    res.headers.append("Vary", "Origin")
  }
  return res
}

const handler: NextMiddleware = clerkEnabled
  ? clerkMiddleware((_auth, req) => withCors(req, NextResponse.next()))
  : (req) => withCors(req, NextResponse.next())

export default function proxy(req: NextRequest, event: NextFetchEvent) {
  // The floor plan images: a ceiling on how many one address can fetch, so the
  // whole set can't be downloaded in a few minutes (see LIMITS.floorplans).
  // Nothing else applies to them: they skip Clerk like every static file.
  if (req.nextUrl.pathname.startsWith("/floorplans/")) {
    return rateLimit(req, "floorplans", LIMITS.floorplans.limit, LIMITS.floorplans.windowMs) ?? NextResponse.next()
  }
  countSocialVisit(req, event)
  const origin = appOrigin(req)
  if (origin && req.method === "OPTIONS") {
    return new NextResponse(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": req.headers.get("access-control-request-headers") ?? "Content-Type",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      },
    })
  }
  return handler(req, event)
}

export const config = {
  matcher: [
    // Everything except Next internals, static assets, and /navigate.
    // Note `.svg` is in the asset list, so every venue's floor plans are served
    // without touching auth.
    "/((?!_next|navigate|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for Clerk's auto-proxy path
    "/__clerk/:path*",
    "/(api|trpc)(.*)",
    // The floor plan images, for their rate limit only (see above).
    "/floorplans/:path*",
  ],
}
