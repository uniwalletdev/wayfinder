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
// Checked across every mapped hospital (scripts/lib-test/audience.test.mjs):
// "delivery" alone would hide the maternity Delivery Suite, "store" a book
// shop, "changing room" the baby changing room, so the words are specific.
const STAFF_ONLY_NAME =
  /\bstaff\b|\bmess\b|on[- ]call (room|accommodation|building|rooms)|\bduty room|locker room|staff changing|^changing rooms?$|loading bay|\blaundry\b|\bplant room|\bpower plant|\bworks\b.*plant|\bstores\b|equipment store|oxygen store|\bsupplies\b|\bworkshops?\b|boiler|substation|switch ?room|server room|\bestates\b|\bporters?\b|goods|deliveries|post room|procurement|logistics|energy centre|residences|accommodation|typing pool|headquarters|board room|clean utility|dirty utility|sluice|medical records|health records|\bhim\b|\bit department|record team/i

// A place for patients and families, whatever else its name says: a car park
// "for staff and patients", a restaurant "staff and public", bereavement
// services at the mortuary, or a map label that runs several places together
// ("Prayer Room Restaurant Shop Mortuary"). Never hidden from visitors.
const FOR_EVERYONE =
  /\bpublic\b|patients?|visitors?|famil(y|ies)|parents?|bereavement|chapel|prayer|spiritual|clinic|\bward\b|\bunit\b|restaurant|caf[eé]|\bshop\b|pharmacy|reception|information|gallery|nursery|labour|maternity|delivery suite|admissions|outpatient|baby|treatment|diagnostic|cancer|children|emergency/i

// A kitchen is the catering kitchen, unless it is the families' own.
const KITCHEN = /\bkitchen\b/i

export function isStaffOnlyPlace(w: Pick<Waypoint, "name" | "staffOnly">): boolean {
  if (typeof w.staffOnly === "boolean") return w.staffOnly
  if (FOR_EVERYONE.test(w.name)) return false
  return STAFF_ONLY_NAME.test(w.name) || KITCHEN.test(w.name)
}

// The places shown to someone: visitors are not offered staff-only ones.
export function placesFor(role: HospitalRole, waypoints: Waypoint[]): Waypoint[] {
  return role === "working" ? waypoints : waypoints.filter((w) => !isStaffOnlyPlace(w))
}

// The quick buttons on a hospital's screen. Visiting: what families look for,
// in that order; the hospital's own list (venue.quickAccess) comes first when
// it has one. Working here: the places a shift moves between.
// `way`: a button that may point at an entrance, car park or drop-off. The
// rest never do: "A&E" is the department, not "A&E drop-off" or a car park
// named for it, and "MRI" is the scanner, not Manchester Royal Infirmary's
// "MRI Entrance 1".
type Want = { match: RegExp; type?: Waypoint["type"][]; way?: boolean; avoid?: RegExp }
const WAY = /entrance|car ?park|parking|drop[- ]?off|cycle|shelter|garage|bus stop/i

const VISITING: Want[] = [
  { match: /main entrance/i, type: ["exit"], way: true },
  { match: /main reception|^reception/i, type: ["reception"] },
  { match: /caf[eé]|restaurant|coffee|lagoon|canteen/i, type: ["canteen"] },
  { match: /toilet|\bwc|baby change/i, type: ["toilet"] },
  { match: /pharmacy/i, type: ["pharmacy"] },
  { match: /\bpals\b|patient advice/i },
  { match: /prayer|chapel|chaplain|multi[- ]?faith|quiet room/i },
  { match: /car park|parking|garage/i, way: true, avoid: /cycle|staff|disabled only|ambulance/i },
  { match: /cash ?machine|\batm\b|cashpoint/i },
  { match: /\bshop\b/i },
]
const WORKING: Want[] = [
  { match: /\bstaff (room|entrance|restaurant|canteen)|\bmess\b/i },
  { match: /theatre/i, avoid: /lecture|greenwood|volunteer/i },
  { match: /intensive care|\bicu\b|\bitu\b|\bpicu\b|\bnicu\b|critical care/i },
  { match: /emergency|\ba ?& ?e\b/i },
  { match: /pharmacy/i, type: ["pharmacy"] },
  { match: /patholog|laborator|\blab\b|blood (sciences|bank)/i },
  { match: /radiolog|x-?ray|imaging|\bmri\b|\bct\b/i },
  { match: /\bporters?\b/i },
  { match: /\bestates\b|facilities (management|office|helpdesk|department)/i },
  { match: /main reception|^reception/i, type: ["reception"] },
]

const OFFICE = /\boffices?\b|\badmin/i

// Labels read off a hospital's published site map that are not places: its
// key, its own name, a directory heading, or letters the reading garbled.
const NOT_A_PLACE = /\bkey to\b|\bkey\b.*symbols|site map|\bdirectory of\b|^nhs$|\blegend\b|^map$|you are here|\bhospitals$|\bcampus$|^entrance\/exit$/i
function isPlaceName(name: string, venueName?: string): boolean {
  const n = name.trim()
  if (n.length < 3 || NOT_A_PLACE.test(n)) return false
  if (venueName && n.toLowerCase() === venueName.toLowerCase()) return false
  // Mostly one- and two-letter scraps: "G 1 Gg 1 1 G 1 G 1 Gg".
  const tokens = n.split(/\s+/)
  if (tokens.length >= 3 && tokens.filter((t) => t.replace(/[^\p{L}\p{N}]/gu, "").length <= 2).length / tokens.length > 0.5) return false
  return true
}

// `learned`: the places this hospital's visitors (or staff) actually go to,
// most first (src/lib/learning/picks.ts): they lead, the rules fill the rest.
export function quickPlacesFor(role: HospitalRole, waypoints: Waypoint[], hospitalList: string[] = [], limit = 8, venueName?: string, learned: string[] = []): Waypoint[] {
  const out: Waypoint[] = []
  const add = (w: Waypoint | undefined) => {
    if (w && !out.some((o) => o.id === w.id || o.name === w.name)) out.push(w)
  }
  const shown = placesFor(role, waypoints).filter((w) => isPlaceName(w.name, venueName))
  // What people here really go to: up to five of those first.
  for (const id of learned) {
    if (out.length >= 5) break
    add(shown.find((w) => w.id === id))
  }
  if (role === "visiting") for (const name of hospitalList) add(shown.find((w) => w.name === name))
  for (const want of role === "visiting" ? VISITING : WORKING) {
    if (out.length >= limit) break
    // The unit itself before its offices: Intensive Care, not its offices.
    const hits = shown
      .filter((w) => want.match.test(w.name) && (want.way || !WAY.test(w.name)) && !want.avoid?.test(w.name))
      .sort((x, y) => Number(OFFICE.test(x.name)) - Number(OFFICE.test(y.name)))
    add(hits.find((w) => !want.type || want.type.includes(w.type)) ?? hits[0])
  }
  // Working here: a few wards fill what is left, then (on a map with few
  // clinical places) the everyday ones, so the row is never empty.
  if (role === "working") {
    for (const w of shown.filter((x) => x.type === "ward")) {
      if (out.length >= limit) break
      add(w)
    }
    if (out.length < 4) {
      for (const name of hospitalList) add(shown.find((w) => w.name === name))
      // The basics only: entrance, reception, café, pharmacy.
      for (const want of [VISITING[0], VISITING[1], VISITING[2], VISITING[4]]) {
        if (out.length >= limit) break
        add(shown.find((w) => want.match.test(w.name) && (want.way || !WAY.test(w.name))))
      }
    }
  }
  return out.slice(0, limit)
}
