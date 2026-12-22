// Visiting or working here: who the map is shown for at a hospital.
//
// Patients, family and friends ("Visiting") and staff, students and volunteers
// ("Working here") look for different things and may use different ways. A
// visitor is not shown staff-only places (the doctors' mess, a loading bay)
// and gets the places families need first; someone working here can find
// everything and is routed the quickest way, through staff corridors where
// they are mapped. No proof is asked: staff doors keep their own locks, and
// this only changes what Findway suggests. Chosen per hospital on the device
// (src/components/WayfinderApp.tsx).
import type { Waypoint } from "./types"

export type HospitalRole = "visiting" | "working"

// Names that say a place is for staff, when the hospital has not said.
const STAFF_ONLY_NAME =
  /\bstaff\b|\bmess\b|on[- ]call|\bduty room|locker|changing room|loading|laundry|\bplant\b|\bstores?\b|mortuary|\bworkshop|boiler|substation|switch ?room|server room|\bestates\b|\bporters?\b|\bsecurity office|goods|delivery|clean utility|dirty utility|sluice|\bmedical records|\bit department/i

// A kitchen is the catering kitchen, unless it is the families' own.
const KITCHEN = /\bkitchen\b/i
const FAMILIES = /parent|family|families|patient|visitor/i

export function isStaffOnlyPlace(w: Pick<Waypoint, "name" | "staffOnly">): boolean {
  if (typeof w.staffOnly === "boolean") return w.staffOnly
  return STAFF_ONLY_NAME.test(w.name) || (KITCHEN.test(w.name) && !FAMILIES.test(w.name))
}

// The places shown to someone: visitors are not offered staff-only ones.
export function placesFor(role: HospitalRole, waypoints: Waypoint[]): Waypoint[] {
  return role === "working" ? waypoints : waypoints.filter((w) => !isStaffOnlyPlace(w))
}

// The quick buttons on a hospital's screen. Visiting: what families look for,
// in that order; the hospital's own list (venue.quickAccess) comes first when
// it has one. Working here: the places a shift moves between.
const VISITING: { match: RegExp; type?: Waypoint["type"][] }[] = [
  { match: /main entrance/i, type: ["exit"] },
  { match: /main reception|^reception/i, type: ["reception"] },
  { match: /caf[eé]|restaurant|coffee|lagoon|canteen/i, type: ["canteen"] },
  { match: /toilet|\bwc|baby change/i, type: ["toilet"] },
  { match: /pharmacy/i, type: ["pharmacy"] },
  { match: /\bpals\b|patient advice/i },
  { match: /prayer|chapel|chaplain|multi[- ]?faith|quiet room/i },
  { match: /car park|parking/i },
  { match: /cash ?machine|\batm\b|cashpoint/i },
  { match: /\bshop\b/i },
]
const WORKING: { match: RegExp; type?: Waypoint["type"][] }[] = [
  { match: /\bstaff (room|entrance|restaurant|canteen)|\bmess\b/i },
  { match: /theatre/i },
  { match: /intensive care|\bicu\b|\bitu\b|\bpicu\b|\bnicu\b|critical care/i },
  { match: /emergency|\ba ?& ?e\b/i },
  { match: /pharmacy/i, type: ["pharmacy"] },
  { match: /patholog|laborator|\blab\b|blood (sciences|bank)/i },
  { match: /radiolog|x-?ray|imaging|\bmri\b|\bct\b/i },
  { match: /\bporters?\b/i },
  { match: /\bestates\b|facilities/i },
  { match: /main reception|^reception/i, type: ["reception"] },
]

const OFFICE = /\boffices?\b|\badmin/i

export function quickPlacesFor(role: HospitalRole, waypoints: Waypoint[], hospitalList: string[] = [], limit = 8): Waypoint[] {
  const out: Waypoint[] = []
  const add = (w: Waypoint | undefined) => {
    if (w && !out.some((o) => o.id === w.id || o.name === w.name)) out.push(w)
  }
  const shown = placesFor(role, waypoints)
  if (role === "visiting") for (const name of hospitalList) add(shown.find((w) => w.name === name))
  for (const want of role === "visiting" ? VISITING : WORKING) {
    if (out.length >= limit) break
    // The unit itself before its offices: Intensive Care, not its offices.
    const hits = shown.filter((w) => want.match.test(w.name)).sort((x, y) => Number(OFFICE.test(x.name)) - Number(OFFICE.test(y.name)))
    add(hits.find((w) => !want.type || want.type.includes(w.type)) ?? hits[0])
  }
  // Working here: a few wards fill what is left.
  if (role === "working") for (const w of shown.filter((x) => x.type === "ward")) {
    if (out.length >= limit) break
    add(w)
  }
  return out.slice(0, limit)
}
