// What a hospital's visitors and staff actually go to: the places routes are
// started to, counted by Visiting / Working here and day (wf_place_picks), with
// no device or person. Each phone counts a place once a day (the app keeps the
// day's list, src/lib/pick-client.ts), so one person cannot push a place up.
//
// Pure ranking here; reading and writing in store.ts and /api/picks.

export type PickAudience = "visitor" | "staff"

export interface PickRow {
  waypointId: string
  audience: PickAudience
  // Whole days ago.
  age: number
  n: number
}

// A place is popular once this many route starts (from this many phone-days)
// back it, weighted so last month counts more than three months ago.
export const MIN_PICKS = 3
export const PICK_HALF_LIFE_DAYS = 30
export const MAX_POPULAR = 8

export interface Popular {
  visitor: string[]
  staff: string[]
}

export function rankPicks(rows: PickRow[]): Popular {
  const out: Popular = { visitor: [], staff: [] }
  for (const audience of ["visitor", "staff"] as const) {
    const by = new Map<string, { total: number; weight: number }>()
    for (const r of rows) {
      if (r.audience !== audience || r.n <= 0) continue
      const e = by.get(r.waypointId) ?? { total: 0, weight: 0 }
      e.total += r.n
      e.weight += r.n * Math.pow(0.5, Math.max(0, r.age) / PICK_HALF_LIFE_DAYS)
      by.set(r.waypointId, e)
    }
    out[audience] = [...by.entries()]
      .filter(([, e]) => e.total >= MIN_PICKS)
      .sort((a, b) => b[1].weight - a[1].weight || a[0].localeCompare(b[0]))
      .slice(0, MAX_POPULAR)
      .map(([id]) => id)
  }
  return out
}

// Totals per place and audience, for the staff-only suggestions.
export function pickTotals(rows: PickRow[]): Map<string, { visitor: number; staff: number }> {
  const t = new Map<string, { visitor: number; staff: number }>()
  for (const r of rows) {
    const e = t.get(r.waypointId) ?? { visitor: 0, staff: 0 }
    e[r.audience] += r.n
    t.set(r.waypointId, e)
  }
  return t
}
