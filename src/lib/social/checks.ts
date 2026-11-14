// The rules every social draft is checked against before a person sees it.
// "block" stops a draft: it cannot be approved until the words change.
// "warn" is for the reviewer: true, but worth a second look.
//
// A healthcare brand loses trust fastest by overclaiming, so these are about
// what a post may say, not how it sounds:
//   - no suggestion that the NHS or a hospital endorses, partners with or runs
//     Findway (Findway's own "Official" listing is fine, by name);
//   - no medical advice, and nothing that sounds like it;
//   - no promise the map cannot keep (live, guaranteed, always accurate);
//   - no hospital whose map has not been checked by eye;
//   - every fact traced to the map entry or page it came from.

export type CheckLevel = "block" | "warn"

export interface Check {
  level: CheckLevel
  id: string
  where: string
  match?: string
  why: string
}

export interface FactSource {
  venue?: string
  waypoint?: string
  field?: string
  page?: string
  feature?: string
  computed?: string
  // A news story a news-day post is about (its link).
  news?: string
  // A Bible reference, for the Sunday verse (King James Version).
  scripture?: string
}

export interface Fact {
  text: string
  source?: FactSource
}

export interface Slide {
  kind: "cover" | "place" | "quote" | "chat" | "steps" | "list" | "screen" | "quiz" | "cta"
  eyebrow?: string
  title: string
  sub?: string
  // Numbered lines, for a "steps" slide.
  items?: string[]
  // A screenshot of the app, for a "screen" slide (a file beside the slides).
  image?: string
}

export type HospitalTier = "verified" | "hand-built" | "unchecked"

// What the rules read of a post. The generator's drafts and the rows the back
// office keeps both have this shape.
export interface CheckablePost {
  format: string
  body?: string
  captions?: Record<string, string>
  slides?: Slide[]
  script?: string[] | null
  facts?: Fact[]
  demo?: { from: string; to: string } | null
  hospital?: { name: string; tier: HospitalTier } | null
  siteChanging?: boolean
}

const RULES: { level: CheckLevel; id: string; re: RegExp; why: string }[] = [
  { level: "block", id: "nhs-endorsement", re: /\bNHS[-\s]+(approved|endorsed|backed|accredited|official|partner(ed|ship)?|recommended)\b/i, why: "suggests NHS endorsement" },
  { level: "block", id: "nhs-app", re: /\b(official\s+NHS|NHS'?s?\s+(own\s+)?app)\b/i, why: "presents Findway as an NHS product" },
  { level: "block", id: "partnership", re: /\b(in\s+partnership\s+with|partnered\s+with|working\s+with|endorsed\s+by|approved\s+by|backed\s+by)\b/i, why: "claims a partnership no record supports" },
  { level: "block", id: "medical-advice", re: /\b(diagnos\w*|symptom\w*|treat(ment|s|ing)?|cure\w*|medication|dosage|you\s+should\s+(take|see\s+a\s+doctor)|emergency\s+advice)\b/i, why: "reads as medical advice" },
  { level: "block", id: "overpromise", re: /\b(guarantee\w*|never\s+get\s+lost|always\s+(accurate|up\s+to\s+date)|100\s*%|real[-\s]?time|live\s+(wait|queue)\w*|wait\s+times?)\b/i, why: "promises more than the map can keep" },
  { level: "block", id: "ai-endorsement", re: /\b(official\s+(chatgpt|openai|claude|anthropic)\s+(app|plugin|partner)|(approved|endorsed|certified|verified|recommended)\s+by\s+(openai|anthropic|chatgpt|claude)|(openai|anthropic)[-\s](approved|endorsed|partner(ed|ship)?))\b/i, why: "suggests OpenAI or Anthropic endorse Findway" },
  { level: "block", id: "nhs-logo", re: /\bNHS\s+logo\b/i, why: "the NHS identity may not be used" },
  { level: "warn", id: "superlative", re: /\b(best|fastest|only|first\s+ever|revolutionary)\b/i, why: "superlative: check it can be backed up" },
  { level: "warn", id: "people", re: /\b(patients?\s+(say|told|love)|staff\s+(say|told|love)|testimonial)\b/i, why: "quotes people: needs their written consent" },
]

// Every piece of text a reader will see.
function texts(brief: CheckablePost): [string, string][] {
  const out: [string, string][] = [["body", brief.body ?? ""]]
  for (const [p, c] of Object.entries(brief.captions ?? {})) out.push([`caption.${p}`, c])
  for (const [i, s] of (brief.slides ?? []).entries()) out.push([`slide${i + 1}`, [s.eyebrow, s.title, s.sub, ...(s.items ?? [])].filter(Boolean).join(" ")])
  for (const [i, line] of (brief.script ?? []).entries()) out.push([`script${i + 1}`, line])
  return out
}

// Names read off the map ("Urgent Treatment Centre", "Community Diagnostic
// Centre") are places, not advice: they are masked before the rules run.
function placeNames(brief: CheckablePost): string[] {
  const names: (string | undefined)[] = [brief.hospital?.name, ...(brief.facts ?? []).map((f) => f.text.split(":")[0])]
  for (const s of brief.slides ?? []) if (s.kind === "place") names.push(s.title)
  if (brief.demo) names.push(brief.demo.from, brief.demo.to)
  return names.filter((n): n is string => !!n && n.length > 2).sort((a, b) => b.length - a.length)
}

function mask(text: string, names: string[]): string {
  let out = text
  for (const n of names) out = out.split(n).join("[place]")
  return out
}

export function checkBrief(brief: CheckablePost): Check[] {
  const found: Check[] = []
  const names = placeNames(brief)
  for (const [where, raw] of texts(brief)) {
    const text = mask(raw, names)
    for (const r of RULES) {
      const m = text.match(r.re)
      if (m && !found.some((f) => f.id === r.id && f.match === m[0].toLowerCase())) {
        found.push({ level: r.level, id: r.id, where, match: m[0].toLowerCase(), why: r.why })
      }
    }
  }
  const tier = brief.hospital?.tier
  if (tier === "unchecked") {
    found.push({ level: "block", id: "unchecked-map", where: "hospital", why: "this hospital's map has not been checked by eye" })
  } else if (tier === "hand-built") {
    found.push({ level: "warn", id: "hand-built-map", where: "hospital", why: "map drawn from the trust's sheet, not yet verified: check the places named against the hospital's own map" })
  }
  if (brief.format === "step-free" && tier !== "verified") {
    found.push({ level: "warn", id: "accessibility-claim", where: "facts", why: "accessibility claim from an unverified map: confirm with the hospital's own access guide" })
  }
  if (brief.hospital && brief.siteChanging) {
    found.push({ level: "warn", id: "site-changing", where: "hospital", why: "the hospital's notes say the site is changing" })
  }
  // A post on the day's news is read by a person before it goes out, even in
  // autopilot: the story may have changed, or may not suit an advert.
  if (brief.format === "sunday-verse") {
    found.push({ level: "warn", id: "sunday-verse", where: "post", why: "the Sunday verse: read the verse and its reference before approving" })
  }
  if (brief.format === "news-video") {
    found.push({ level: "warn", id: "news-day", where: "post", why: "a daily or news-day video: watch it, and read the story it links to, before approving" })
  }
  if (!brief.facts?.length || brief.facts.some((f) => !f.source)) {
    found.push({ level: "block", id: "untraced-fact", where: "facts", why: "a fact has no source" })
  }
  return found
}

export const isBlocked = (checks: Check[]) => checks.some((c) => c.level === "block")
