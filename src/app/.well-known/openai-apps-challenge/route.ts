// OpenAI's domain check for Findway's plugin in ChatGPT: when the plugin is
// submitted, OpenAI gives a token and reads it back from
// https://findway.ai/.well-known/openai-apps-challenge to see the MCP server's
// domain is ours. The token is public by design; it lives in the
// OPENAI_APPS_CHALLENGE environment variable (Vercel) so a new one needs no
// code change. CHALLENGE below is used when the variable is not set.

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const CHALLENGE = "t-WZ6neQhnurwitbio7gok00YS8VcO3HR471jwkCXAU"

export function GET() {
  const token = (process.env.OPENAI_APPS_CHALLENGE ?? CHALLENGE).trim()
  if (!token) return new Response("Not found", { status: 404 })
  return new Response(token, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  })
}
