// Which AI assistant sent someone to Findway, for the back office's counts of
// visits and questions from ChatGPT, Claude and the rest. Pure: the MCP route,
// the visit beacon, the API and the tests all use these.
//
// Only the assistant's name and the day are counted: never the question, the
// conversation, an address or anything that could tell one person from
// another (see the privacy page).

export const ASSISTANTS = ["chatgpt", "claude", "perplexity", "gemini", "copilot", "grok", "siri", "other"] as const
export type Assistant = (typeof ASSISTANTS)[number]

export const isAssistant = (s: unknown): s is Assistant => typeof s === "string" && (ASSISTANTS as readonly string[]).includes(s)

export const ASSISTANT_LABELS: Record<Assistant, string> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  perplexity: "Perplexity",
  gemini: "Gemini",
  copilot: "Copilot",
  grok: "Grok",
  siri: "Siri",
  other: "Other AI apps",
}

// The query parameter Findway's MCP server adds to the links it gives an
// assistant ("via=chatgpt"), so a visit from one is recognised even when the
// assistant sends no referrer and adds no utm_source of its own.
export const VIA_PARAM = "via"

// Hosts and utm_source values the assistants use. ChatGPT adds
// utm_source=chatgpt.com to links it shows; the others are known by the page
// they were opened from.
const BY_NAME: [RegExp, Assistant][] = [
  [/(^|\.)chatgpt\.com$|(^|\.)openai\.com$|^chatgpt$|^openai$/, "chatgpt"],
  [/(^|\.)claude\.ai$|(^|\.)anthropic\.com$|^claude$|^anthropic$/, "claude"],
  [/(^|\.)perplexity\.ai$|^perplexity$/, "perplexity"],
  [/^gemini\.google\.com$|^gemini$|^bard\.google\.com$/, "gemini"],
  [/^copilot\.microsoft\.com$|^copilot$/, "copilot"],
  [/(^|\.)grok\.com$|(^|\.)x\.ai$|^grok$|^xai$/, "grok"],
  [/^siri$/, "siri"],
]

function byName(raw: string | null | undefined): Assistant | null {
  const v = (raw ?? "").trim().toLowerCase()
  if (!v) return null
  for (const [re, a] of BY_NAME) if (re.test(v)) return a
  return null
}

function hostOf(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

// The assistant a page was opened from: Findway's own via= tag first, then the
// link's utm_source, then the page it came from. null for an ordinary visit.
export function assistantOfVisit(v: { via?: string | null; utmSource?: string | null; referrer?: string | null }): Assistant | null {
  if (v.via) return isAssistant(v.via) ? v.via : byName(v.via) ?? "other"
  return byName(v.utmSource) ?? byName(hostOf(v.referrer))
}

// The assistant calling Findway's MCP server, from its User-Agent. ChatGPT's
// calls name OpenAI; Claude's name Claude or Anthropic. Anything else that
// speaks MCP is "other".
export function assistantOfUserAgent(ua: string | null | undefined): Assistant {
  const v = (ua ?? "").toLowerCase()
  if (/openai|chatgpt/.test(v)) return "chatgpt"
  if (/claude|anthropic/.test(v)) return "claude"
  if (/perplexity/.test(v)) return "perplexity"
  if (/gemini|google/.test(v)) return "gemini"
  if (/copilot|microsoft/.test(v)) return "copilot"
  if (/grok|xai|x\.ai/.test(v)) return "grok"
  // The iPhone app's Siri actions ("Findway-iOS-Siri").
  if (/siri/.test(v)) return "siri"
  return "other"
}

// Adds via=<assistant> to every link on `origin` inside a tool's answer (its
// text and its structured content), leaving other links alone.
export function tagLinks<T>(value: T, origin: string, assistant: Assistant): T {
  const escaped = origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const re = new RegExp(`${escaped}/[^\\s"'<>)\\]]*`, "g")
  const tag = (s: string) =>
    s.replace(re, (url) => {
      try {
        const u = new URL(url)
        if (!u.searchParams.has(VIA_PARAM)) u.searchParams.set(VIA_PARAM, assistant)
        return u.toString()
      } catch {
        return url
      }
    })
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return tag(v)
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    return v
  }
  return walk(value) as T
}

// What is counted, per assistant and day.
export const AI_KINDS = ["visit-web", "visit-app", "find_place", "find_hospital", "list_places"] as const
export type AiKind = (typeof AI_KINDS)[number]
export const isAiKind = (s: unknown): s is AiKind => typeof s === "string" && (AI_KINDS as readonly string[]).includes(s)

// Utm and via parameters to take out of the address once counted, so a link
// shared on from the page is not counted again as coming from the assistant.
export const COUNTED_PARAMS = [VIA_PARAM, "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]
