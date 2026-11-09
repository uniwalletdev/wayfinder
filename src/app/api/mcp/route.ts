// The Findway app in ChatGPT, and any other MCP client: MCP's Streamable HTTP
// transport, stateless (src/lib/mcp/server.ts). POST a JSON-RPC message and get
// JSON back. There is no event stream to open, so GET and DELETE are refused as
// the transport says a server without one must. Read-only public map data and
// no sign-in, so there is nothing for a cross-site page to abuse; the limits
// are there to keep a loop from pinning an instance.
//
// Nothing a client sends is stored: the question is answered and forgotten.
// Only a count is kept, per day, of which tool answered for which assistant
// (src/lib/ai-counts.ts), and the links in the answer carry via=<assistant>.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

import { SEED_VENUES } from "@/lib/venues"
import { siteUrl } from "@/lib/site-url"
import { handleBody, parseError } from "@/lib/mcp/server"
import { rateLimit, readCappedJson, LIMITS, BODY_LIMITS } from "@/lib/rate-limit"
import { after } from "next/server"
import { isDatabaseConfigured } from "@/lib/db"
import { assistantOfUserAgent, isAiKind } from "@/lib/ai-visits"
import { recordAiCount } from "@/lib/ai-counts"

const JSON_HEADERS = { "cache-control": "no-store" }

export async function POST(request: Request) {
  const limited = rateLimit(request, "mcp", LIMITS.mcp.limit, LIMITS.mcp.windowMs)
  if (limited) return limited
  const read = await readCappedJson<unknown>(request, BODY_LIMITS.mcp)
  if (!read.ok) {
    if (read.reason === "too_large") return Response.json({ error: "too_large" }, { status: 413 })
    return Response.json(parseError(), { status: 400, headers: JSON_HEADERS })
  }
  if (asksForList(read.body)) {
    const listLimited = rateLimit(request, "mcp-list", LIMITS.mcpList.limit, LIMITS.mcpList.windowMs)
    if (listLimited) return listLimited
  }
  const assistant = assistantOfUserAgent(request.headers.get("user-agent"))
  const reply = handleBody(read.body, { venues: SEED_VENUES, base: siteUrl(), assistant })
  // One count per question, by assistant and tool, once the answer is sent:
  // not the question itself (see the privacy page).
  const tools = toolsCalled(read.body)
  if (tools.length && isDatabaseConfigured()) {
    after(async () => {
      for (const tool of tools) {
        await recordAiCount(assistant, tool).catch((err) => console.warn("Could not count an AI question:", err instanceof Error ? err.message : err))
      }
    })
  }
  // Only notifications (or responses) came in: accepted, nothing to say.
  if (reply === null) return new Response(null, { status: 202 })
  return Response.json(reply, { headers: JSON_HEADERS })
}

// The known tools a message (or a batch) calls.
function toolsCalled(body: unknown) {
  const messages = Array.isArray(body) ? body : [body]
  return messages.flatMap((m) => {
    if (!m || typeof m !== "object") return []
    const msg = m as { method?: unknown; params?: { name?: unknown } }
    return msg.method === "tools/call" && isAiKind(msg.params?.name) ? [msg.params.name] : []
  })
}

// Whether a message (or any message in a batch) calls list_places, the tool
// that returns a hospital's whole list of places.
function asksForList(body: unknown): boolean {
  const messages = Array.isArray(body) ? body : [body]
  return messages.some((m) => {
    if (!m || typeof m !== "object") return false
    const msg = m as { method?: unknown; params?: { name?: unknown } }
    return msg.method === "tools/call" && msg.params?.name === "list_places"
  })
}

function notOffered() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } })
}

export const GET = notOffered
export const DELETE = notOffered
