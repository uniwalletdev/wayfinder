import "server-only"
import Anthropic from "@anthropic-ai/sdk"
import { query } from "../db"
import { PROPOSALS_SCHEMA, SYSTEM_PROMPT, notesMessage, proposalsToSuggestions, type Note } from "./notes"
import type { Suggestion } from "./aggregate"

// Reads one hospital's recent map and route notes with Claude, or with
// ChatGPT when only OPENAI_API_KEY is set (src/lib/learning/notes.ts has the
// prompt and the rules; both get the same). Runs in the nightly rebuild, only
// when the hospital has notes it has not read before.

// The topics in the feedback form that are about the map.
const TOPICS = ["route", "map"]

export async function recentNotes(venueId: string): Promise<Note[]> {
  const { rows } = await query<{ id: string; topic: string; message: string; created_at: string }>(
    `select id::text, topic, message, created_at::text from public.feedback
      where venue_id = $1 and resolved_at is null and created_at > now() - interval '30 days'
        and ((kind = 'support' and topic = any($2::text[])) or (kind = 'report' and topic = 'misleading'))
        and char_length(message) >= 8
      order by created_at desc limit 40`,
    [venueId, TOPICS]
  )
  return rows.map((r) => ({ id: r.id, topic: r.topic, message: r.message, createdAt: Date.parse(r.created_at) }))
}

// Which model reads the notes, if any.
export function notesReader(): "claude" | "openai" | null {
  if (process.env.ANTHROPIC_API_KEY?.trim()) return "claude"
  if (process.env.OPENAI_API_KEY?.trim()) return "openai"
  return null
}

// The proposals for these notes, as suggestions; an empty list when there are
// none, or the answer is not one to act on (a refusal, a cut-off answer).
// Null when the notes were not read (no key, or the call failed), so they are
// read again the next night rather than taken as read.
export async function suggestFromNotes(venueName: string, places: string[], notes: Note[]): Promise<Suggestion[] | null> {
  if (!notes.length) return []
  const reader = notesReader()
  if (!reader) return null
  if (reader === "openai") return suggestWithOpenAI(process.env.OPENAI_API_KEY!.trim(), venueName, places, notes)
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY!.trim() })
  try {
    const response = await client.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "medium", format: { type: "json_schema", schema: PROPOSALS_SCHEMA as unknown as Record<string, unknown> } },
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: notesMessage(venueName, places, notes) }],
    })
    // A refusal or a cut-off answer is not something to act on.
    if (response.stop_reason !== "end_turn") return []
    const text = response.content.find((b) => b.type === "text")
    if (!text || text.type !== "text") return []
    return proposalsToSuggestions(JSON.parse(text.text), notes)
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) console.warn("Map notes: rate limited; trying again tomorrow")
    else if (err instanceof Anthropic.APIError) console.warn(`Map notes: API error ${err.status}; trying again tomorrow`)
    else console.warn("Map notes failed:", err instanceof Error ? err.message : err)
    return null
  }
}

// ChatGPT's reading (OpenAI Responses API): the same instructions and the
// same schema, strict. OPENAI_MODEL picks the model.
async function suggestWithOpenAI(key: string, venueName: string, places: string[], notes: Note[]): Promise<Suggestion[] | null> {
  try {
    const res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL?.trim() || "gpt-5.4-mini",
        max_output_tokens: 16000,
        instructions: SYSTEM_PROMPT,
        input: notesMessage(venueName, places, notes),
        text: { format: { type: "json_schema", name: "map_note_proposals", schema: PROPOSALS_SCHEMA, strict: true } },
      }),
      signal: AbortSignal.timeout(120_000),
    })
    const data = (await res.json().catch(() => null)) as {
      error?: { message?: string } | null
      status?: string
      output_text?: string
      output?: { type: string; content?: { type: string; text?: string }[] }[]
    } | null
    if (!res.ok) {
      console.warn(`Map notes: OpenAI answered ${res.status}; trying again tomorrow`)
      return null
    }
    // A cut-off answer is not something to act on.
    if (data?.status && data.status !== "completed") return []
    let text = typeof data?.output_text === "string" ? data.output_text : ""
    for (const item of data?.output ?? []) {
      if (text || item.type !== "message") continue
      for (const c of item.content ?? []) if (!text && c.type === "output_text" && c.text) text = c.text
    }
    return text ? proposalsToSuggestions(JSON.parse(text), notes) : []
  } catch (err) {
    console.warn("Map notes failed:", err instanceof Error ? err.message : err)
    return null
  }
}
