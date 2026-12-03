import { Waypoint, FloorPlan, WaypointType, FloorNaming } from "./types"

// Generic, venue-agnostic presentation helpers for waypoints and floors. These
// used to live in `gosh-data.ts`, hard-wired to a single hospital; they are now
// shared by every venue so any mapped place can render the same way.

export const ALL_WAYPOINT_TYPES: WaypointType[] = [
  "ward", "department", "lift", "stairs", "toilet",
  "exit", "reception", "canteen", "pharmacy", "other",
]

export const WAYPOINT_TYPE_ICONS: Record<string, string> = {
  ward: "🏥",
  department: "🏢",
  lift: "🛗",
  stairs: "🪜",
  toilet: "🚻",
  exit: "🚪",
  reception: "💁",
  canteen: "🍽️",
  pharmacy: "💊",
  other: "📍",
}

export const WAYPOINT_TYPE_LABELS: Record<string, string> = {
  ward: "Ward",
  department: "Department",
  lift: "Lift",
  stairs: "Stairs",
  toilet: "Toilets",
  exit: "Exit / Entrance",
  reception: "Reception",
  canteen: "Café / Restaurant",
  pharmacy: "Pharmacy",
  other: "Other",
}

// Full label for a floor. A venue can override the generic scheme with its own
// storey numbering (e.g. GOSH's "Level 2" ground floor); without one, floor 0
// is the Ground Floor, positives are Floor N and negatives are Basement N.
//
// A venue scheme that renumbers the ground floor has to SAY which one it is.
// Without that, "Level 2" is unreadable to anyone who does not already know the
// building: it gives no clue whether you are standing on it or two storeys below
// it, and at GOSH the honest answer is that you walk in off the street onto
// Level 2 at both the Main Entrance and the ambulance entrance. The generic
// scheme never had this problem, because "Ground Floor" says so in the name —
// the offset scheme silently dropped the one word that was doing the work.
// What a venue's own scheme calls a storey: its sign name ("LG") or its number.
export function storeyName(floor: number, naming: FloorNaming): string {
  return naming.signs?.[String(floor)] ?? String(floor + naming.groundLevel)
}

export function floorLabel(floor: number, naming?: FloorNaming): string {
  if (naming) {
    const label = `${naming.word ?? "Level"} ${storeyName(floor, naming)}`
    return floor === 0 ? `${label} (ground floor)` : label
  }
  if (floor === 0) return "Ground Floor"
  if (floor < 0) return `Basement ${Math.abs(floor)}`
  return `Floor ${floor}`
}

// The same fact for places too tight for the full label — the floor rail's 38px
// pills, a tooltip, an aria-label. Says nothing about any particular venue: the
// only claim it makes is the one the naming scheme already encodes.
export function floorGroundHint(floor: number, naming?: FloorNaming): string | null {
  if (!naming || floor !== 0) return null
  return `${naming.word ?? "Level"} ${storeyName(0, naming)} — the ground floor`
}

// Compact label for the floor rail. Mirrors floorLabel: with a venue scheme it
// uses the word's initial + level number (GOSH → "L2"…"L5"); otherwise G / N / BN.
export function floorShortLabel(floor: number, naming?: FloorNaming): string {
  if (naming?.signs) return storeyName(floor, naming)
  if (naming) return `${(naming.word ?? "Level").charAt(0).toUpperCase()}${floor + naming.groundLevel}`
  if (floor === 0) return "G"
  if (floor < 0) return `B${Math.abs(floor)}`
  return String(floor)
}

// A waypoint's description for display beside its floor label. Many venues
// write the storey into the description ("Variety Club Building, Level 2"),
// which is right for the data — src/lib/buildings.ts reads the building off
// it — but under a "Level 2 (ground floor)" label it says the floor twice.
// The trailing ", Level N" / ", Floor N" is dropped; anything that carries
// more than the floor ("Levels 0-1", "(4 lifts)") is kept.
export function waypointDetail(w: Pick<Waypoint, "description">): string | undefined {
  const d = w.description?.trim()
  if (!d) return undefined
  const out = d
    .replace(/,\s*(?:Level|Floor)\s*-?\d+(?=\s*(?:\(|$))/i, "")
    .replace(/\s{2,}/g, " ")
    .trim()
  return out || undefined
}

// Build the list of floors that actually have data, rather than a fixed list.
// Combines floors that have a plan with any floor referenced by a waypoint, so
// that surveyed/custom locations on new floors automatically become selectable.
export function getAvailableFloors(floorPlans: FloorPlan[], waypoints: Waypoint[]): number[] {
  const floors = new Set<number>(floorPlans.map((fp) => fp.floor))
  waypoints.forEach((w) => floors.add(w.floor))
  return [...floors].sort((a, b) => a - b)
}
