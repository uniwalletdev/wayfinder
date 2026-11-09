// Optional: Claude rewrites a draft's captions per platform, in the voice each
// one rewards, from the draft's own facts and nothing else. The rewrite goes
// through the same checks as the template; if it fails any blocking rule, the
// template captions stay and the reason is recorded. Either way a person
// approves the post.
//
// Credentials come from the environment (ANTHROPIC_API_KEY, or an
// `ant auth login` profile), as the SDK resolves them.
import Anthropic from "@anthropic-ai/sdk"
import { checkBrief } from "../../../src/lib/social/checks.ts"

export const MODEL = "claude-opus-5-5"

const SYSTEM = `You write social posts for Findway, a free app that gives step-by-step directions inside hospitals around the world, from the entrance to a ward, clinic or department. Readers may be anywhere: name the hospital and its town when the facts give them, and never assume the reader's country.

Write one caption per platform listed. Use only the facts given: never add a place, floor, building, opening time, service or number that is not in them. Write in plain English with British spelling (as findway.ai does), warm and simple, for someone anxious about finding their way to an appointment.

Rules that cannot bend:
- Never say or imply that a hospital, a health service (such as the NHS) or a trust endorses, partners with, runs or recommends Findway.
- Never give or suggest medical advice, and never mention symptoms, diagnoses or treatments.
- Never promise live or real-time information, wait times, or that the map is always right. Keep the line telling people to follow the hospital's signs and ask staff on the day.
- No superlatives you cannot prove (best, fastest, only, first).
- No quotes from patients or staff.
- Never say or imply that OpenAI, Anthropic, ChatGPT or Claude endorse, partner with or approved Findway, and never say Findway is listed in ChatGPT's or Claude's directory unless the facts say so.

Per platform:
- tiktok: one short hook line first, then two or three short lines. End with "Link in bio."
- instagram: a hook line, a short paragraph, then "Link in bio."
- youtube: a title-like first line under 70 characters, then one or two sentences, then the link.
- facebook: two or three friendly sentences, then the link.
- linkedin: professional, for people who run hospitals; three short paragraphs at most, then the link.
Put the hashtags you are given at the end, unchanged. Use the links exactly as given.`

const SCHEMA = {
  type: "object",
  properties: {
    captions: {
      type: "object",
      properties: Object.fromEntries(["instagram", "tiktok", "youtube", "facebook", "linkedin"].map((p) => [p, { type: "string" }])),
      additionalProperties: false,
    },
  },
  required: ["captions"],
  additionalProperties: false,
}

function request(brief) {
  return [
    `Format: ${brief.format} (${brief.audience})`,
    brief.hospital ? `Hospital: ${brief.hospital.name}` : "",
    `Platforms: ${brief.platforms.join(", ")}`,
    `Facts:\n${brief.facts.map((f) => `- ${f.text}`).join("\n")}`,
    `Draft to improve:\n${brief.body}`,
    `Links:\n${brief.platforms.map((p) => `- ${p}: ${brief.links[p]}`).join("\n")}`,
    `Hashtags: ${brief.hashtags.map((h) => `#${h}`).join(" ")}`,
  ]
    .filter(Boolean)
    .join("\n\n")
}

export async function rewriteCaptions(brief, client = new Anthropic()) {
  let response
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      // If a safety classifier declines, the API retries on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      messages: [{ role: "user", content: request(brief) }],
    })
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error("Claude: no valid credentials (set ANTHROPIC_API_KEY)")
    if (err instanceof Anthropic.RateLimitError) return { ok: false, reason: "rate limited; template kept" }
    if (err instanceof Anthropic.APIError) return { ok: false, reason: `API error ${err.status}; template kept` }
    throw err
  }
  if (response.stop_reason === "refusal") return { ok: false, reason: "declined; template kept" }
  if (response.stop_reason === "max_tokens") return { ok: false, reason: "cut off; template kept" }
  const text = response.content.find((b) => b.type === "text")?.text
  let captions
  try {
    captions = JSON.parse(text ?? "").captions
  } catch {
    return { ok: false, reason: "unreadable answer; template kept" }
  }
  const missing = brief.platforms.filter((p) => !captions?.[p]?.trim())
  if (missing.length) return { ok: false, reason: `no caption for ${missing.join(", ")}; template kept` }
  const kept = Object.fromEntries(brief.platforms.map((p) => [p, captions[p].trim()]))
  // A caption that lost its tracked link loses the count of what it brought in.
  const unlinked = brief.platforms.filter((p) => !["instagram", "tiktok"].includes(p) && !kept[p].includes(brief.links[p]))
  if (unlinked.length) return { ok: false, reason: `link changed or missing for ${unlinked.join(", ")}; template kept`, rejected: kept }
  const checks = checkBrief({ ...brief, captions: kept })
  const blocked = checks.filter((c) => c.level === "block")
  if (blocked.length) return { ok: false, reason: `failed checks (${blocked.map((c) => c.id).join(", ")}); template kept`, rejected: kept }
  return { ok: true, captions: kept, checks }
}
