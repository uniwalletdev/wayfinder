// Hospital groups: an NHS trust's hospitals shown as one card that opens to
// list them (src/components/HospitalGroups.tsx). The groups themselves are
// generated (src/lib/venues/hospital-groups-data.ts). Pure.

import type { Coordinates, VenueSummary } from "./types"
import { distanceMeters } from "./routing"
import type { NearVenue } from "./explore"

export interface HospitalGroupMember {
  // A mapped venue's id, or a register site's ODS code.
  key: string
  // A hospital mapped as part of another map (data/mapped-within.json): that
  // map's venue id and the place in it to open at, the Royal London Hospital
  // for Integrated Medicine's building in the Great Ormond Street map.
  venue?: string
  place?: string
  name: string
  lat: number
  lng: number
}

export interface HospitalGroup {
  id: string
  // The trust's code in the NHS register.
  trust: string
  name: string
  short: string
  badge: string
  color: string
  aliases: string[]
  members: HospitalGroupMember[]
}


// The groups by member: a mapped venue by its id, a register hospital by its
// ODS code.
export function indexGroups(groups: readonly HospitalGroup[]): Map<string, HospitalGroup> {
  const out = new Map<string, HospitalGroup>()
  for (const g of groups) for (const m of g.members) out.set(m.key, g)
  return out
}

export function keysOf(v: Pick<VenueSummary, "id" | "odsCode">): string[] {
  return v.odsCode ? [v.id, v.odsCode] : [v.id]
}

export function groupOf(v: Pick<VenueSummary, "id" | "odsCode">, index: Map<string, HospitalGroup>): HospitalGroup | null {
  for (const k of keysOf(v)) {
    const g = index.get(k)
    if (g) return g
  }
  return null
}

export interface GroupMemberRow {
  name: string
  key: string
  // The hospital to open; missing while the country's list is loading.
  venue: VenueSummary | null
  // The place in that map to open at, for a hospital mapped inside another.
  place?: string
  // Where it is, from the group: enough for directions while venue is missing.
  at: Coordinates
  distanceM: number
}

export type NearbyEntry =
  | { kind: "group"; group: HospitalGroup; members: GroupMemberRow[]; nearestM: number }
  | { kind: "hospital"; near: NearVenue }

// A group's hospitals, nearest first, each with its venue when listed.
export function groupMembers(group: HospitalGroup, byKey: Map<string, VenueSummary>, ref: Coordinates | null): GroupMemberRow[] {
  const rows = group.members.map((m) => {
    const venue = byKey.get(m.venue ?? m.key) ?? null
    const at = m.place ? { lat: m.lat, lng: m.lng } : venue?.center ?? { lat: m.lat, lng: m.lng }
    return { name: m.name, key: m.key, venue, ...(m.place ? { place: m.place } : {}), at, distanceM: ref ? distanceMeters(ref, at) : NaN }
  })
  return ref ? rows.sort((a, b) => a.distanceM - b.distanceM) : rows
}

// Hospitals near someone, with a group's hospitals gathered into one entry
// where the nearest of them stood. `skip` holds listings that are not a
// hospital of their own (a unit, an outreach clinic, another name).
export function groupNearby(
  nearby: readonly NearVenue[],
  index: Map<string, HospitalGroup>,
  byKey: Map<string, VenueSummary>,
  ref: Coordinates | null,
  skip: ReadonlySet<string> = new Set()
): NearbyEntry[] {
  const out: NearbyEntry[] = []
  const seen = new Set<string>()
  for (const near of nearby) {
    const g = groupOf(near.venue, index)
    if (g) {
      if (seen.has(g.id)) continue
      seen.add(g.id)
      const members = groupMembers(g, byKey, ref)
      out.push({ kind: "group", group: g, members, nearestM: Math.min(near.distanceM, ...members.map((m) => m.distanceM).filter(Number.isFinite)) })
      continue
    }
    if (keysOf(near.venue).some((k) => skip.has(k))) continue
    out.push({ kind: "hospital", near })
  }
  return out
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’.]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()

// The groups a search names: "barts", "uclh", "royal free", "imperial".
export function matchGroups(query: string, groups: readonly HospitalGroup[], limit = 2): HospitalGroup[] {
  const q = fold(query)
  if (q.length < 2) return []
  const scored: { g: HospitalGroup; score: number }[] = []
  for (const g of groups) {
    let best = 0
    for (const label of [g.short, g.name, ...g.aliases]) {
      const l = fold(label)
      if (l === q) best = Math.max(best, 100)
      else if (l.startsWith(q)) best = Math.max(best, 80)
      else if (` ${l}`.includes(` ${q}`)) best = Math.max(best, q.length >= 4 ? 60 : 0)
    }
    if (best) scored.push({ g, score: best + Math.min(g.members.length, 10) })
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.g)
}

// A hospital's badge when it is in no group: two letters from its name and a
// colour of its own, the same every time.
const BADGE_COLOURS = ["#7C4DDB", "#E0533D", "#1A9E8F", "#2A78D6", "#D9801A", "#C2416E", "#3F8F3A", "#5562D6", "#0E8AA8", "#9A5B2E"]
const SKIP_WORDS = new Set(["the", "of", "and", "for", "at", "nhs", "st", "saint"])
export function badgeOf(name: string): { letters: string; color: string } {
  const words = name
    .replace(/\(.*?\)/g, " ")
    .replace(/['’]/g, "")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !SKIP_WORDS.has(w.toLowerCase()))
  const letters = words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? "H").slice(0, 2)
  let h = 7
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return { letters: letters.toUpperCase(), color: BADGE_COLOURS[h % BADGE_COLOURS.length] }
}
