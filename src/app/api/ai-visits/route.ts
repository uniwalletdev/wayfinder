// One visit from an AI assistant, sent by the page (src/components/AiVisitBeacon.tsx)
// on the website or in the apps: the assistant's name and where it landed
// (web or app). Nothing else is read or kept. Rate limited, and accepted
// quietly without a database, like the other counters.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { isDatabaseConfigured } from "@/lib/db"
import { isAssistant } from "@/lib/ai-visits"
import { recordAiCount } from "@/lib/ai-counts"
import { rateLimit, LIMITS } from "@/lib/rate-limit"

const MAX_BODY = 200

export async function POST(request: Request) {
  const limited = rateLimit(request, "ai-visits", LIMITS.aiVisits.limit, LIMITS.aiVisits.windowMs)
  if (limited) return limited
  const raw = await request.text().catch(() => "")
  if (raw.length > MAX_BODY) return new Response(null, { status: 413 })
  let body: { assistant?: unknown; surface?: unknown } = {}
  try {
    body = JSON.parse(raw)
  } catch {
    return new Response(null, { status: 400 })
  }
  if (!isAssistant(body.assistant) || (body.surface !== "web" && body.surface !== "app")) return new Response(null, { status: 400 })
  if (isDatabaseConfigured()) {
    try {
      await recordAiCount(body.assistant, body.surface === "app" ? "visit-app" : "visit-web")
    } catch (err) {
      console.warn("Could not count an AI visit:", err instanceof Error ? err.message : err)
    }
  }
  return new Response(null, { status: 204 })
}
