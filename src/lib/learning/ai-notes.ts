import "server-only"
import Anthropic from "@anthropic-ai/sdk"
import { query } from "../db"
import { PROPOSALS_SCHEMA, SYSTEM_PROMPT, notesMessage, proposalsToSuggestions, type Note } from "./notes"
import type { Suggestion } from "./aggregate"

// Reads one hospital's recent map and route notes with Claude
// (src/lib/learning/notes.ts has the prompt and the rules). Runs in the
// nightly rebuild, only when ANTHROPIC_API_KEY is set, and only when the
// hospital has notes it has not read before.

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

// Claude's proposals for these notes, as suggestions. An empty list when
// there is no key, nothing to read, or the answer cannot be used: a night
// without AI suggestions is a normal night.
export async function suggestFromNotes(venueName: string, places: string[], notes: Note[]): Promise<Suggestion[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey || !notes.length) return []
  const client = new Anthropic({ apiKey })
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
    else if (err instanceof Anthropic.APIError) console.warn(`Map notes: API error ${err.status}`)
    else console.warn("Map notes failed:", err instanceof Error ? err.message : err)
    return []
  }
}
