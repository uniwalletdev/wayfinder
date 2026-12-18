// Tidying the back office's list of missed searches (src/lib/backoffice/data.ts).
//
// Before December 2026 the app recorded a search after a pause in typing, so
// one person looking for Diabetes & Endocrinology left "diabetes",
// "diabetes and e", "diabetes and endocr" and "diabetes and endocrinology
// department": four rows for one miss. A search that the same hospital's
// list holds a longer form of is folded into it. The app now records only the
// last search when search closes (src/components/SearchModal.tsx).

export interface MissRow {
  venueKey: string
  query: string
  count: number
  suggested: number
  firstSeen: string
  lastSeen: string
}

export type FoldedMiss<T extends MissRow> = T & { alsoTyped: string[] }

export function foldTypedOnTheWay<T extends MissRow>(rows: T[]): FoldedMiss<T>[] {
  const key = (r: MissRow) => r.query.trim().toLowerCase()
  // Longest first, so each search folds into the longest form that starts with it.
  const byLength = [...rows].sort((a, b) => key(b).length - key(a).length)
  const kept: FoldedMiss<T>[] = []
  for (const r of byLength) {
    const into = kept.find((k) => k.venueKey === r.venueKey && key(k).startsWith(key(r)) && key(k) !== key(r))
    if (into) {
      into.alsoTyped.push(r.query)
      // The same person, typing on: not more people, so the larger count stands.
      into.count = Math.max(into.count, r.count)
      into.suggested += r.suggested
      if (r.firstSeen < into.firstSeen) into.firstSeen = r.firstSeen
      if (r.lastSeen > into.lastSeen) into.lastSeen = r.lastSeen
    } else {
      kept.push({ ...r, alsoTyped: [] })
    }
  }
  // Back in the list's order: most searched, then most recent.
  return kept.sort((a, b) => b.count - a.count || (a.lastSeen < b.lastSeen ? 1 : a.lastSeen > b.lastSeen ? -1 : 0))
}

// A readable name for a hospital the app knows only by its directory id:
// "nhs-warrington-hospital" is Warrington Hospital.
export function nameFromKey(key: string): string {
  const words = key.replace(/^nhs-/, "").replace(/-\d+$/, "").split("-").filter(Boolean)
  return words.map((w) => (w === "and" || w === "of" ? w : w[0].toUpperCase() + w.slice(1))).join(" ") || key
}
