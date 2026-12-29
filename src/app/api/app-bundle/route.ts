// GET /api/app-bundle?platform=ios&native=1.0.12&stamp=1767000000 → { update }:
// the newest published bundle of the app's screens for that phone, or null
// (docs/live-updates.md). Bundles are GitHub releases tagged app-bundle-…,
// made by .github/workflows/app-bundle.yml on every merge to main; the phone
// downloads the files it lacks from GitHub. Nothing about the phone is stored.
// APP_LIVE_UPDATES=off on the deployment stops every update at once.

export const runtime = "nodejs"

import { offerFor, parseManifest, type BundleManifest } from "@/lib/live-update-rules"
import { rateLimit, LIMITS } from "@/lib/rate-limit"

const REPO = "uniwalletdev/wayfinder"
const HEADERS = { "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=3600" }

interface Release {
  tag_name: string
  draft: boolean
}

async function latestManifest(): Promise<{ manifest: BundleManifest | null; base: string } | null> {
  const auth: Record<string, string> = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Findway", ...auth },
    next: { revalidate: 300 },
  })
  if (!res.ok) return null
  const releases = (await res.json()) as Release[]
  // Published only: a release is a draft until every file is up.
  const latest = releases.find((r) => !r.draft && r.tag_name.startsWith("app-bundle-"))
  if (!latest) return null
  const base = `https://github.com/${REPO}/releases/download/${latest.tag_name}/`
  const m = await fetch(`${base}manifest.json`, { headers: { "User-Agent": "Findway" }, next: { revalidate: 300 } })
  if (!m.ok) return null
  return { manifest: parseManifest(await m.json()), base }
}

export async function GET(request: Request) {
  const limited = rateLimit(request, "app-version", LIMITS.appVersion.limit, LIMITS.appVersion.windowMs)
  if (limited) return limited
  if (process.env.APP_LIVE_UPDATES === "off") return Response.json({ update: null }, { headers: HEADERS })
  const q = new URL(request.url).searchParams
  const phone = { platform: q.get("platform") ?? "", native: q.get("native") ?? "", stamp: Number(q.get("stamp") ?? 0) || 0 }
  try {
    const latest = await latestManifest()
    return Response.json({ update: latest ? offerFor(latest.manifest, phone, latest.base) : null }, { headers: HEADERS })
  } catch (err) {
    console.warn("Could not read the app bundles:", err instanceof Error ? err.message : err)
    return Response.json({ update: null }, { headers: { "Cache-Control": "no-store" } })
  }
}
