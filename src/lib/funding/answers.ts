// The answer helper on /admin/funding (docs/funding.md): an owner pastes the
// questions of a funder's real application form, and ChatGPT writes answers to
// exactly those questions from Findway's facts. It never submits anything: the
// owner checks the answers, pastes them into the funder's form and submits.
//
// Pure: no I/O, so the rules are unit-tested (scripts/lib-test/funding.test.mjs).
// The response is read with responseText from ./finder.

export const MAX_QUESTIONS_LENGTH = 12_000

export type QuestionsCheck = { ok: true; text: string } | { ok: false; reason: string }

// What the owner pasted: something to answer, not too long.
export function cleanQuestions(input: unknown): QuestionsCheck {
  if (typeof input !== "string") return { ok: false, reason: "Paste the form's questions first." }
  const text = input.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
  if (text.replace(/\s/g, "").length < 10) return { ok: false, reason: "Paste the form's questions first." }
  if (text.length > MAX_QUESTIONS_LENGTH) return { ok: false, reason: `That is more than ${MAX_QUESTIONS_LENGTH.toLocaleString("en-GB")} characters. Paste one section of the form at a time.` }
  return { ok: true, text }
}

export const ANSWER_INSTRUCTIONS = `You write application answers for Findway, a startup that gives turn-by-turn directions inside hospitals. The founder will check every answer, paste it into the funder's form and submit it themselves.

Answer the funder's questions below, in their order:
- Write each question exactly as given, then its answer under it, with a blank line between one question and the next.
- Use ONLY the facts about Findway given below. Never invent numbers, names, customers, partners, users, revenue, awards or plans. Where an answer needs a fact that is not there, write [blank: what is needed], for example [blank: number of hospitals in pilots].
- Keep to any word or character limit a question states, and stay well inside it. With no limit, keep answers short: two to five plain sentences.
- Answer what is asked, specifically, for this funder. No slogans, no filler.
- Write as the founder ("we"), in plain British English.
- If a question asks something the founder must decide or declare (a budget, a legal declaration, a signature, consent), write [founder to complete] instead of an answer.
- If something suggests Findway is not eligible (for example a minimum amount raised, team size, or a required partner), say so in one line at the very top, starting "Check eligibility:".`

export interface AnswerContext {
  name: string
  url: string
  why: string | null
}

export function answerInput(o: AnswerContext, facts: { question: string; answer: string }[], questions: string): string {
  const known = facts.map((f) => `- ${f.question}: ${f.answer.trim() || "[blank]"}`).join("\n")
  return `FUNDER: ${o.name} (${o.url})${o.why ? `\nWHY IT MAY FIT: ${o.why}` : ""}\n\nFACTS ABOUT FINDWAY (the only facts you may use):\n${known}\n\nTHE FORM'S QUESTIONS:\n${questions}`
}

export function answerRequest(key: string, model: string, input: string): { url: string; init: { method: "POST"; headers: Record<string, string>; body: string } } {
  return {
    url: "https://api.openai.com/v1/responses",
    init: {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, instructions: ANSWER_INSTRUCTIONS, input, max_output_tokens: 8_000 }),
    },
  }
}

export const ANSWERS_NOT_SET_UP = "To write answers here, add OPENAI_API_KEY in Vercel (the same ChatGPT key as in GitHub) and redeploy."
