import type { Suggestion } from "./aggregate"

// What people wrote, turned into suggestions a person can act on.
//
// Visitors' notes ("A route was wrong", "A map is wrong or missing" in the
// feedback form) say things no signal can: "the door by the pharmacy is
// locked after 8pm", "Ward 9 moved to the new block". Claude reads them for a
// hospital and proposes structured changes. These are only ever suggestions in
// the review queue, of kind "ai-note". Nothing written by AI changes the map
// until a person approves it, and approving one records it; it does not edit
// anything by itself.
//
// Pure: the prompt, the schema the answer must follow, scrubbing personal
// details out of notes before they are sent, and turning the answer into
// suggestions. The call itself is in ai-notes.ts. Tested in
// scripts/lib-test/learning.test.mjs.

export interface Note {
  id: string
  topic: string
  message: string
  createdAt: number
}

export const CHANGES = ["staff-only", "closed", "closed-at-times", "wrong-route", "wrong-pin", "missing-place", "other"] as const
export type Change = (typeof CHANGES)[number]

export interface Proposal {
  change: Change
  place: string
  hours: string
  summary: string
  notes: number[]
}

// The most notes read for one hospital in one go: the newest are kept.
export const MAX_NOTES = 40
const MAX_NOTE_CHARS = 600

// Emails, phone numbers and long digit runs (hospital numbers, NHS numbers)
// are taken out before a note leaves the server. What is left describes a
// place, which is all the suggestion needs.
export function scrub(text: string): string {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/(?:\+?\d[\s-]?){9,}\d/g, "[number]")
    .replace(/\b\d{6,}\b/g, "[number]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NOTE_CHARS)
}

export const SYSTEM_PROMPT = `You help keep a hospital's indoor map accurate. Visitors who used the map left short notes saying a route or the map was wrong. Read them and propose changes a map editor could check and make.

Rules:
- Propose only what the notes actually say. Do not guess at causes or invent places, times or details.
- Combine notes that describe the same thing into one proposal, and list every note number it rests on.
- Name the place as the notes do, or as it appears in the list of known places when a note clearly means one of them.
- "hours" is when a restriction applies, if a note says (for example "after 20:00" or "weekends"). Otherwise leave it empty.
- "summary" is one plain sentence for the editor, with no personal details about anyone.
- Ignore notes that are not about where things are or how to get there (praise, complaints about care, questions). They need no proposal.
- If no note describes a change, return an empty list.

Changes:
- staff-only: a way or area visitors were sent through is for staff only.
- closed: a way, door or area is closed or locked.
- closed-at-times: closed or locked only at some times (give the hours).
- wrong-route: the directions were wrong in another way.
- wrong-pin: a place is shown in the wrong spot.
- missing-place: a place people needed is not on the map.
- other: anything else about the map.`

export const PROPOSALS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["proposals"],
  properties: {
    proposals: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["change", "place", "hours", "summary", "notes"],
        properties: {
          change: { type: "string", enum: [...CHANGES] },
          place: { type: "string" },
          hours: { type: "string" },
          summary: { type: "string" },
          notes: { type: "array", items: { type: "integer" } },
        },
      },
    },
  },
} as const

// The message for one hospital: its name, the places on its map (so a note's
// "the pharmacy" can be matched), and the notes, numbered, newest first.
export function notesMessage(venueName: string, places: string[], notes: Note[]): string {
  const known = [...new Set(places)].slice(0, 300)
  const lines = notes.slice(0, MAX_NOTES).map((n, i) => `${i + 1}. [${n.topic}] ${scrub(n.message)}`)
  return [
    `Hospital: ${venueName}`,
    known.length ? `Known places on its map: ${known.join("; ")}` : "Known places on its map: (none listed)",
    "",
    "Visitors' notes:",
    ...lines,
  ].join("\n")
}

// A stable key for a set of notes, so the same notes are not read again
// night after night.
export function notesKey(notes: Note[]): string {
  return notes
    .slice(0, MAX_NOTES)
    .map((n) => n.id)
    .sort()
    .join(",")
}

function isProposal(v: unknown): v is Proposal {
  const o = v as Record<string, unknown> | null
  return (
    !!o &&
    (CHANGES as readonly unknown[]).includes(o.change) &&
    typeof o.place === "string" &&
    typeof o.hours === "string" &&
    typeof o.summary === "string" &&
    Array.isArray(o.notes) &&
    o.notes.every((n) => Number.isInteger(n))
  )
}

const LABEL: Record<Change, string> = {
  "staff-only": "Staff only",
  closed: "Closed",
  "closed-at-times": "Closed at times",
  "wrong-route": "Wrong route",
  "wrong-pin": "Pin in the wrong spot",
  "missing-place": "Not on the map",
  other: "Map problem",
}

// Claude's answer as review-queue suggestions. Anything that does not fit
// the schema, or cites no note that exists, is dropped.
export function proposalsToSuggestions(answer: unknown, notes: Note[]): Suggestion[] {
  const list = (answer as { proposals?: unknown } | null)?.proposals
  if (!Array.isArray(list)) return []
  const shown = notes.slice(0, MAX_NOTES)
  const out: Suggestion[] = []
  for (const p of list) {
    if (!isProposal(p)) continue
    const cited = [...new Set(p.notes)].filter((n) => n >= 1 && n <= shown.length).map((n) => shown[n - 1])
    if (!cited.length) continue
    const place = scrub(p.place).slice(0, 120)
    const hours = scrub(p.hours).slice(0, 80)
    const summary = scrub(p.summary).slice(0, 300)
    out.push({
      id: `ai-note:${p.change}:${place.toLowerCase()}`,
      kind: "ai-note",
      devices: 0,
      reports: cited.length,
      weight: cited.length,
      lastSeen: new Date(Math.max(...cited.map((n) => n.createdAt))).toISOString(),
      confidence: Math.min(1, 0.15 * cited.length),
      why: `${LABEL[p.change]}${place ? `: ${place}` : ""}${hours ? ` (${hours})` : ""}. ${summary} (From ${cited.length} visitor note${cited.length === 1 ? "" : "s"}, read by AI: check before acting.)`,
    })
  }
  return out
}
