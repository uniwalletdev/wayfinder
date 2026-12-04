// Google's domain check for Findway's connected app (Gemini and AI Mode in
// Search, Google Connected Console): Google gives a verification value and
// reads it back from https://findway.ai/.well-known/google-connected-apps,
// with no redirect, to see the MCP server's domain is ours. The value is
// public by design; it lives in the GOOGLE_CONNECTED_APPS_VERIFICATION
// environment variable (Vercel), so setting it needs no code change. Until
// then the path answers 404. See docs/chatgpt-app.md (Gemini).

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export function GET() {
  const value = (process.env.GOOGLE_CONNECTED_APPS_VERIFICATION ?? "").trim()
  if (!value) return new Response("Not found", { status: 404 })
  // Google may give the whole file (JSON) or a bare token: either is served as given.
  const json = value.startsWith("{") || value.startsWith("[")
  return new Response(value, {
    headers: { "Content-Type": json ? "application/json; charset=utf-8" : "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  })
}
