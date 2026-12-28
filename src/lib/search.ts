import { Waypoint } from "./types"
import { englishFor } from "./i18n/glossary"
import { FILLER_WORDS, KIND_WORDS, PLACE_SYNONYMS } from "./place-words"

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
function scoreField(q: string, tokens: string[], field: string, fuzzy = true, places = false): number {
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

  // Searching for a place (not a hospital): real typos ("endiscopy", "watd")
  // and searches with a word too many ("parkside car paking").
  if (places) {
    const hit = tokens.filter((t) => words.some((w) => wordMatches(t, w)))
    if (hit.length === tokens.length) return TYPO_SCORE
    if (tokens.length >= 2) {
      // Some words land: enough when the longest (most telling) ones do. A
      // number says which one ("Entrance 4", "Ward 307"), and a word for a kind
      // of place says nothing about which ("Green clinic" is not the Allergy
      // Clinic), so a missed number, or a hit on that word alone, is no match.
      const telling = tokens.filter((t) => !KIND_WORDS.has(t))
      const longest = Math.max(0, ...telling.map((t) => t.length))
      if (
        longest >= 5 &&
        !tokens.some((t) => /\d/.test(t) && !hit.includes(t)) &&
        telling.filter((t) => t.length === longest).every((t) => hit.includes(t))
      ) {
        return PARTIAL_SCORE + Math.round((40 * hit.length) / tokens.length)
      }
    }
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

// Searching for a place inside a hospital (not for a hospital): typos, words
// people use for a place that its sign does not (src/lib/place-words.ts),
// filler words and the hospital's own name ("MRI Stratford" at Stratford
// Hospital) are allowed for.
export interface PlaceSearch {
  places: true
  // The hospital being searched, whose name in a search says nothing.
  venueName?: string
}

export function scoreWaypoint(
  query: string,
  name: string,
  description: string | undefined,
  typeLabel: string,
  opts?: PlaceSearch
): number {
  // Searched in another language: the English words it means count too, a
  // little below a direct match.
  let best = scoreOne(query, name, description, typeLabel)
  for (const en of englishOf(query)) best = Math.max(best, scoreOne(en, name, description, typeLabel) * 0.9)
  if (opts?.places) {
    // The words as typed may be misspelt; a synonym swapped in is spelt right,
    // so it must match properly, not by letters in order or a near-spelling.
    for (const v of placeVariants(query, opts.venueName)) best = Math.max(best, scoreOne(v.q, name, description, typeLabel, v.asTyped ? "typed" : "exact") * v.weight)
  }
  return best
}

// A typo'd or partly matching place name: above letters-in-order (300), below
// a word found as typed. 300 to 305 stays free: other code reads that band as
// "letters in order only" (src/lib/mcp/hospital-tools.ts).
const TYPO_SCORE = 380
const PARTIAL_SCORE = 220

// Whether a typed word is this word of a name: its start, or the word (or its
// start) with a slip of the finger - one letter wrong, missing, extra or
// swapped in words of four letters or more, two in words of seven or more.
function wordMatches(t: string, w: string): boolean {
  if (w.startsWith(t)) return true
  const allowed = t.length >= 7 ? 2 : t.length >= 4 ? 1 : 0
  if (!allowed || /^\d+$/.test(t)) return false
  return editDistance(t, w) <= allowed || (w.length > t.length && editDistance(t, w.slice(0, t.length)) <= allowed)
}

// Damerau-Levenshtein distance (adjacent swaps count as one), on short words.
function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

// The other ways a place search can be read, with how much each counts: the
// words that matter (no filler, no hospital name), and those words with each
// synonym swapped in ("blood test" also as "phlebotomy").
const variantCache = new Map<string, { q: string; weight: number; asTyped: boolean }[]>()
export function placeVariants(query: string, venueName?: string): { q: string; weight: number; asTyped: boolean }[] {
  const key = `${query}\u0000${venueName ?? ""}`
  const cached = variantCache.get(key)
  if (cached) return cached
  const q = normalize(query).replace(/[^\p{L}\p{N}&' -]+/gu, " ").replace(/\s+/g, " ").trim()
  const venueWords = new Set(normalize(venueName ?? "").split(/[^\p{L}\p{N}']+/u).filter((w) => w.length >= 3))
  const kept = q.split(" ").filter((w) => w && !FILLER_WORDS.has(w) && !venueWords.has(w))
  const core = kept.length ? kept.join(" ") : q
  const out: { q: string; weight: number; asTyped: boolean }[] = []
  const add = (v: string, weight: number, asTyped = false) => {
    if (v && !out.some((o) => o.q === v)) out.push({ q: v, weight, asTyped })
  }
  // As typed (or its telling words): typos and a word too many allowed.
  add(core, core === q ? 1 : 0.97, true)
  const padded = ` ${core} `
  for (const group of PLACE_SYNONYMS) {
    // The group's word as typed, or (a one-word search) misspelt: "echocardiagram".
    const said =
      group.find((term) => padded.includes(` ${term} `)) ??
      (kept.length === 1 && core.length >= 6 ? group.find((term) => !term.includes(" ") && wordMatches(core, term) && term.length >= core.length - 2) : undefined)
    if (!said) continue
    for (const alt of group) {
      if (alt === said || alt.length < 3) continue
      add(padded.includes(` ${said} `) ? padded.replace(` ${said} `, ` ${alt} `).trim() : alt, 0.88)
    }
    if (out.length > 24) break
  }
  if (variantCache.size > 200) variantCache.clear()
  variantCache.set(key, out)
  return out
}

// "plain": a search as typed; "typed": a place search as typed, typos allowed;
// "exact": a synonym swapped in, matched only properly.
type Mode = "plain" | "typed" | "exact"

function scoreOne(query: string, name: string, description: string | undefined, typeLabel: string, mode: Mode = "plain"): number {
  const q = normalize(query)
  if (!q) return 0
  const tokens = q.split(" ").filter(Boolean)

  const best = Math.max(
    scoreField(q, tokens, name, mode !== "exact", mode === "typed"),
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
  typeLabelOf: (w: Waypoint) => string,
  venueName?: string
): Waypoint[] {
  const opts: PlaceSearch = { places: true, venueName }
  return waypoints
    .map((w) => ({ w, score: scoreWaypoint(query, w.name, w.description, typeLabelOf(w), opts) }))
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
  const rooms = nearestRooms(query, waypoints, limit)
  if (rooms.length) return rooms
  const q = fuzzyKey(query)
  if (q.length < 3) return []
  return waypoints
    .map((w) => ({ w, score: diceSimilarity(q, fuzzyKey(w.name)) }))
    .filter((x) => x.score >= 0.34)
    .sort((a, b) => b.score - a.score || a.w.name.localeCompare(b.w.name))
    .slice(0, limit)
    .map((x) => x.w)
}

// A room number that no place has ("C452", "GD-247"): the places with the
// nearest numbers, the same letters and all but the last digit (or two) the
// same, are on its corridor or floor. Broomfield's map gives C450 (Writtle
// Ward) and C453 (the Diabetes Centre), both Zone C, Level 4.
const ROOM = /^([a-z]{1,3}) ?[-–]? ?(\d{2,4})$/
const ROOM_IN_TEXT = /\b([a-z]{1,3}) ?[-–]? ?(\d{2,4})\b/g
function nearestRooms(query: string, waypoints: Waypoint[], limit: number): Waypoint[] {
  const m = ROOM.exec(normalize(query))
  if (!m) return []
  const [, letters, digits] = m
  for (const keep of [digits.length - 1, digits.length - 2]) {
    if (keep < 1) break
    const found: { w: Waypoint; off: number }[] = []
    for (const w of waypoints) {
      let off = Infinity
      for (const [, l, d] of normalize(`${w.name} ${w.description ?? ""}`).matchAll(ROOM_IN_TEXT)) {
        if (l === letters && d.length === digits.length && d.slice(0, keep) === digits.slice(0, keep)) off = Math.min(off, Math.abs(Number(d) - Number(digits)))
      }
      if (off < Infinity) found.push({ w, off })
    }
    if (found.length) return found.sort((a, b) => a.off - b.off || a.w.name.localeCompare(b.w.name)).slice(0, limit).map((x) => x.w)
  }
  return []
}
