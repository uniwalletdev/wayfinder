import MOVED from "./directory-moved.json"

// NHS directory ids that one of Findway's maps has taken over (see
// directory-moved.json): where a saved hospital, a recent or a shared link
// carrying one should go now. `place` is the waypoint to open at, for a
// building of a mapped hospital.

export interface MovedTo {
  venue: string
  place?: string
}

// `closed`: a hospital no longer in the register. Its id is kept from other
// rows, and opens nothing.
const IDS: Record<string, { venue?: string; place?: string; ods?: string; closed?: boolean }> = MOVED.ids

// The ids no row may be given again.
export const MOVED_DIRECTORY_IDS: ReadonlySet<string> = new Set(Object.keys(IDS))

// Where a directory id has moved to, or null when it has not.
export function movedDirectoryVenue(id: string | null | undefined): MovedTo | null {
  const m = id && Object.prototype.hasOwnProperty.call(IDS, id) ? IDS[id] : null
  return m?.venue ? { venue: m.venue, ...(m.place ? { place: m.place } : {}) } : null
}
