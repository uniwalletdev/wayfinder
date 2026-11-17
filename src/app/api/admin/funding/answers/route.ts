// The answer helper: ChatGPT answers a funder's real application questions
// from Findway's facts, and the answers become the row's draft. It never
// submits anything. docs/funding.md; src/lib/funding/answers.ts.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 120
import { isDatabaseConfigured } from "@/lib/db"
import { requireStaff, audit } from "@/lib/backoffice/staff"
import { ok, fail } from "@/lib/backoffice/http"
import { readCappedJson, rateLimit } from "@/lib/rate-limit"
import { PROFILE_FIELDS } from "@/lib/funding/profile"
import { DEFAULT_MODEL, responseText } from "@/lib/funding/finder"
import { cleanQuestions, answerInput, answerRequest, ANSWERS_NOT_SET_UP, MAX_QUESTIONS_LENGTH } from "@/lib/funding/answers"
import { getOpportunity, getProfile, saveDraft } from "@/lib/funding/data"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  const { staff, response } = await requireStaff(request, "funding.edit")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const key = process.env.OPENAI_API_KEY?.trim()
  if (!key) return fail(503, "answers_not_configured", { reason: ANSWERS_NOT_SET_UP })
  // Each answer is a paid ChatGPT call: a few an hour is plenty for one person.
  const limited = rateLimit(request, "funding-answers", 30, 60 * 60 * 1000)
  if (limited) return limited
  const read = await readCappedJson<{ id?: unknown; questions?: unknown }>(request, MAX_QUESTIONS_LENGTH * 2 + 1024)
  const id = read.ok && typeof read.body?.id === "string" && UUID.test(read.body.id) ? read.body.id : ""
  if (!id) return fail(400, "bad_request")
  const questions = cleanQuestions(read.ok ? read.body?.questions : undefined)
  if (!questions.ok) return fail(400, "bad_questions", { reason: questions.reason })
  try {
    const [opportunity, profile] = await Promise.all([getOpportunity(id), getProfile()])
    if (!opportunity) return fail(404, "not_found")
    const facts = PROFILE_FIELDS.map((f) => ({ question: f.label, answer: profile.answers[f.key] ?? "" }))
    const req = answerRequest(key, process.env.OPENAI_MODEL?.trim() || DEFAULT_MODEL, answerInput(opportunity, facts, questions.text))
    const res = await fetch(req.url, { ...req.init, signal: AbortSignal.timeout(110_000), cache: "no-store" })
    const body = (await res.json().catch(() => ({}))) as { status?: string; error?: { message?: string } }
    if (!res.ok) {
      console.warn("Funding answers: ChatGPT answered", res.status, body?.error?.message)
      return fail(502, "answers_failed", { reason: res.status === 401 ? "ChatGPT refused OPENAI_API_KEY. Check the key in Vercel." : "ChatGPT could not write the answers. Try again in a minute." })
    }
    const draft = responseText(body).trim()
    if (!draft) return fail(502, "answers_failed", { reason: "ChatGPT returned no answers. Try again, or paste fewer questions at once." })
    await saveDraft(id, draft, staff.userId)
    await audit(staff, "funding.answers", id, { name: opportunity.name, characters: draft.length })
    return ok({ ok: true, draft })
  } catch (err) {
    console.warn("Funding answers: failed:", err instanceof Error ? err.message : err)
    return fail(502, "answers_failed", { reason: "Could not write the answers. Try again in a minute." })
  }
}
