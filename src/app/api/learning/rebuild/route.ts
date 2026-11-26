// Rebuilds what the map has learned, from the signals people sent while
// navigating (src/lib/learning). Called nightly by
// .github/workflows/map-learning.yml with LEARNING_SECRET (at least 32
// characters, the same value as the repository secret).
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300
import { timingSafeEqual } from "node:crypto"
import { isDatabaseConfigured } from "@/lib/db"
import { rebuildLearning } from "@/lib/learning/store"

function authorised(request: Request): boolean {
  const secret = process.env.LEARNING_SECRET?.trim() || ""
  if (secret.length < 32) return false
  const got = Buffer.from(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "")
  const want = Buffer.from(secret)
  return got.length === want.length && timingSafeEqual(got, want)
}

export async function POST(request: Request) {
  if (!authorised(request)) return Response.json({ error: "unauthorised" }, { status: 401 })
  if (!isDatabaseConfigured()) return Response.json({ error: "no_database" }, { status: 503 })
  try {
    return Response.json(await rebuildLearning(), { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.warn("Map learning rebuild failed:", err instanceof Error ? err.message : err)
    return Response.json({ error: "rebuild_failed" }, { status: 500 })
  }
}
