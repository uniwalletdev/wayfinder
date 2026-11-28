import { Waypoint } from "./types"
import { englishFor } from "./i18n/glossary"

// Smarter on-venue search: rank a venue's own waypoints by how well they match
// what the user typed, instead of a flat substring filter that returns hits in
// arbitrary array order. The aim is that the *closest* match rises to the top
// even when several points share similar names (e.g. "Ward A", "Ward A1",
// "Ward Annexe") — for any venue, not just the seeded one.

// Lowercase, strip accents, collapse whitespace — so "Café"/"cafe" and stray
// spacing compare equal, which matters once places can be mapped worldwide.
function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
}

// Is `needle` a subsequence of `haystack` (same chars, in order, gaps allowed)?
// Gives light tolerance for typos and abbreviations ("paeds" → "paediatrics").
function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (haystack[j] === needle[i]) i++
  }
  return i === needle.length
}

// Score how well one field matches the query. 0 means "no match"; larger is
// better. The bands are ordered so an exact/prefix hit always outranks a
// mid-string or fuzzy one. `fuzzy` allows the last-resort subsequence match:
// it is meant for a mistyped or abbreviated NAME ("paeds" → Paediatrics), and
// over a long description it matches almost anything — "pharm" was surfacing
// "Ramp to Southwood" because p, h, a, r, m appear in that order somewhere in
// "step-free ramp between the Mittal Children's Medical Centre…".
function scoreField(q: string, tokens: string[], field: string, fuzzy = true): number {
  const f = normalize(field)
  if (!f) return 0

  if (f === q) return 1000
  if (f.startsWith(q)) return 850 - Math.min(f.length - q.length, 120)

  const words = f.split(" ")
  if (words.some((w) => w.startsWith(q))) return 720

  const idx = f.indexOf(q)
  if (idx >= 0) return 600 - Math.min(idx, 100)

  // Multi-word queries: reward when every token lands — as a word-prefix first
  // ("main lift" → "Main Lobby Lift"), otherwise anywhere in the text.
  if (tokens.length > 1) {
    if (tokens.every((t) => words.some((w) => w.startsWith(t)))) return 560
    if (tokens.every((t) => f.includes(t))) return 460
  }

  // Last resort: fuzzy subsequence, only for queries long enough to be meaningful.
  if (fuzzy && q.length >= 3 && isSubsequence(q, f)) return 300

  return 0
}

// Combined relevance of a waypoint: the best of its name (full weight),
// description (half) and human type label (e.g. "Toilet", lighter still), plus a
// small nudge that favours shorter, more specific names when scores are close.
// The English words someone means when they search in another language
// ("apteka" → Pharmacy), remembered for the last few queries since every
// place is scored against the same one.
const englishCache = new Map<string, string[]>()
function englishOf(query: string): string[] {
  let hit = englishCache.get(query)
  if (!hit) {
    hit = englishFor(query)
    if (englishCache.size > 50) englishCache.clear()
    englishCache.set(query, hit)
  }
  return hit
}

export function scoreWaypoint(
  query: string,
  name: string,
  description: string | undefined,
  typeLabel: string
): number {
  // Searched in another language: the English words it means count too, a
  // little below a direct match.
  let best = scoreOne(query, name, description, typeLabel)
  for (const en of englishOf(query)) best = Math.max(best, scoreOne(en, name, description, typeLabel) * 0.9)
  return best
}

function scoreOne(query: string, name: string, description: string | undefined, typeLabel: string): number {
  const q = normalize(query)
  if (!q) return 0
  const tokens = q.split(" ").filter(Boolean)

  const best = Math.max(
    scoreField(q, tokens, name),
    description ? scoreField(q, tokens, description, false) * 0.5 : 0,
    scoreField(q, tokens, typeLabel, false) * 0.4
  )
  if (best <= 0) return 0

  const nudge = Math.max(0, 40 - normalize(name).length) * 0.1
  return best + nudge
}

// Filter a venue's waypoints to those matching `query`, best match first.
export function rankWaypoints(
  query: string,
  waypoints: Waypoint[],
  typeLabelOf: (w: Waypoint) => string
): Waypoint[] {
  return waypoints
    .map((w) => ({ w, score: scoreWaypoint(query, w.name, w.description, typeLabelOf(w)) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.w.name.localeCompare(b.w.name))
    .map((x) => x.w)
}

// Letters and digits only — so "X-Ray"/"xray" and "farmacy"/"pharmacy" compare
// on their sounds-alike core rather than punctuation and spacing.
function fuzzyKey(s: string): string {
  return normalize(s).replace(/[^\p{L}\p{N}]+/gu, "")
}

// Sørensen–Dice similarity over character bigrams (0..1). Cheap, and tolerant
// of exactly the errors people type: swapped/missing letters, joined words.
function diceSimilarity(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0
  const bCounts = new Map<string, number>()
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2)
    bCounts.set(g, (bCounts.get(g) ?? 0) + 1)
  }
  let common = 0
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2)
    const c = bCounts.get(g) ?? 0
    if (c > 0) {
      common++
      bCounts.set(g, c - 1)
    }
  }
  return (2 * common) / (a.length - 1 + (b.length - 1))
}

// "Did you mean …?" candidates for a query that matched nothing. Deliberately
// looser than rankWaypoints — these are suggestions to tap, not results — but
// thresholded so unrelated names don't surface as noise.
export function rankNearMisses(query: string, waypoints: Waypoint[], limit = 3): Waypoint[] {
  const q = fuzzyKey(query)
  if (q.length < 3) return []
  return waypoints
    .map((w) => ({ w, score: diceSimilarity(q, fuzzyKey(w.name)) }))
    .filter((x) => x.score >= 0.34)
    .sort((a, b) => b.score - a.score || a.w.name.localeCompare(b.w.name))
    .slice(0, limit)
    .map((x) => x.w)
}
