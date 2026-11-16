// The weekly funding finder's way in (docs/funding.md). It reads the facts it
// may use and the pages already listed (GET), and adds what it found (POST).
// It cannot change or delete anything an owner has acted on, and it never
// applies for anything: an owner does that from /admin/funding.
//
// Authorization: Bearer <FUNDING_AGENT_TOKEN>. With no token configured the
// endpoint is closed.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { isDatabaseConfigured } from "@/lib/db"
import { readCappedJson, rateLimit, LIMITS } from "@/lib/rate-limit"
import { PROFILE_FIELDS } from "@/lib/funding/profile"
import { checkOpportunity, KINDS, MAX_PER_RUN, MAX_DRAFT_LENGTH, type NewOpportunity } from "@/lib/funding/opportunities"
import { agentTokenConfigured, tokenMatches, describeAuth } from "@/lib/funding/token"
import { getProfile, listedPages, addOpportunities, recordFinderRun } from "@/lib/funding/data"

const noStore = { "Cache-Control": "no-store" }
const json = (status: number, body: unknown) => Response.json(body, { status, headers: noStore })

function gate(request: Request): Response | null {
  const limited = rateLimit(request, "funding-agent", LIMITS.fundingAgent.limit, LIMITS.fundingAgent.windowMs)
  if (limited) return limited
  if (!agentTokenConfigured(process.env.FUNDING_AGENT_TOKEN)) return json(503, { error: "not_configured" })
  const authorization = request.headers.get("authorization")
  if (!tokenMatches(authorization, process.env.FUNDING_AGENT_TOKEN)) return json(401, { error: "unauthorized", received: describeAuth(authorization) })
  if (!isDatabaseConfigured()) return json(503, { error: "no_database" })
  return null
}

export async function GET(request: Request) {
  const refused = gate(request)
  if (refused) return refused
  try {
    const [profile, listed] = await Promise.all([getProfile(), listedPages()])
    return json(200, {
      today: new Date().toISOString().slice(0, 10),
      // The only facts a draft may use. An empty answer is a [blank] in a draft.
      profile: PROFILE_FIELDS.map((f) => ({ key: f.key, question: f.label, answer: profile.answers[f.key] ?? "" })),
      // Every page already listed: never add these again.
      listed,
      rules: {
        maxPerRun: MAX_PER_RUN,
        kinds: KINDS,
        maxDraftLength: MAX_DRAFT_LENGTH,
        fields: "name, url (https, the funder's own page), kind, amount, nextDate (YYYY-MM-DD), dateNote, fit (1-5), why, draft",
      },
    })
  } catch (err) {
    console.warn("Funding finder: could not read:", err instanceof Error ? err.message : err)
    return json(500, { error: "read_failed" })
  }
}

// { opportunities: [...] }: at most MAX_PER_RUN, each checked on its own. The
// answer lists what was added, what was already listed and what was refused.
export async function POST(request: Request) {
  const refused = gate(request)
  if (refused) return refused
  const read = await readCappedJson<{ opportunities?: unknown }>(request, (MAX_DRAFT_LENGTH + 4_000) * MAX_PER_RUN)
  if (!read.ok) return json(400, { error: read.reason })
  const list = Array.isArray(read.body?.opportunities) ? read.body.opportunities : null
  if (!list) return json(400, { error: "bad_request", reason: "send { opportunities: [...] }" })
  const good: NewOpportunity[] = []
  const rejected: { index: number; reason: string }[] = []
  list.forEach((item, index) => {
    if (index >= MAX_PER_RUN) return rejected.push({ index, reason: `at most ${MAX_PER_RUN} a run` })
    const c = checkOpportunity(item)
    if (c.ok) good.push(c.value)
    else rejected.push({ index, reason: c.reason })
  })
  try {
    const { added, skipped } = await addOpportunities(good)
    await recordFinderRun({ added: added.length, skipped: skipped.length, rejected: rejected.length, names: added })
    return json(200, { added, alreadyListed: skipped, rejected })
  } catch (err) {
    console.warn("Funding finder: could not save:", err instanceof Error ? err.message : err)
    return json(500, { error: "save_failed" })
  }
}
