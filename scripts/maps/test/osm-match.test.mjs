// Checks for the OpenStreetMap cross-check (lib/osm-match.mjs).
//
// The case that motivated it is reproduced here. GOSH's Queen Square buildings
// were drawn on the wrong side of Powis Place, so their pins sat 60-120 m from
// the buildings the street map labels. The fixture puts a feature where the
// street map marks each one (read off a screenshot of the app over the Mapbox
// basemap, and for the Sight and Sound Centre from Historic England's listing);
// the old pins must be flagged, and the regenerated venue must not be.
//
// Run: node scripts/maps/test/osm-match.test.mjs
import { readFileSync } from "node:fs"
import { group, check, report } from "../../nhs/test/harness.mjs"
import { loadVenues } from "../lib/venue-source.mjs"
import {
  normaliseName, distinctiveWords, nameScore, namesOf, geometryOf, measure, candidatePins, matchVenue, placementFit, elementsFromReport, planeAbout,
} from "../lib/osm-match.mjs"

const near = (a, b, tol) => Math.abs(a - b) <= tol

group("names")
check("apostrophes and ampersands", normaliseName("Paul O'Gorman & Co") === "paul ogorman and co", normaliseName("Paul O'Gorman & Co"))
check("a leading 'the' goes", normaliseName("The Zayed Centre") === "zayed centre")
check("generic words are not distinctive", JSON.stringify(distinctiveWords("Main Entrance")) === "[]")
check("a building's own word is", JSON.stringify(distinctiveWords("Barclay House")) === '["barclay"]')
check("identical names score 3", nameScore("Barclay House", "Barclay House") === 3)
check("a pin's words inside a longer name score 2", nameScore("The Zayed Centre for Research", "Zayed Centre for Research into Rare Disease in Children") === 2)
check("a shorter feature name inside the pin's scores 1", nameScore("Barclay House Archives", "Barclay House") === 1)
check("a generic name never matches", nameScore("Pharmacy", "Pharmacy") === 0)
check("different buildings do not match", nameScore("Barclay House", "Weston House") === 0)
check("a word inside a word does not count", nameScore("Rabbit", "Rabbitson House") === 0)
check("every name tag is read", JSON.stringify(namesOf({ name: "Sight and Sound Centre", old_name: "Italian Hospital;Ospedale Italiano" })) === '["Sight and Sound Centre","Italian Hospital","Ospedale Italiano"]')

group("distances are to the outline")
// A 40 m x 40 m building about a point.
const box = (lat, lng, half, name, id = 1) => {
  const p = planeAbout({ lat, lng })
  const c = [[-half, -half], [half, -half], [half, half], [-half, half], [-half, -half]].map(([x, y]) => p.toLL({ x, y }))
  return { type: "way", id, tags: { name, building: "yes" }, geometry: c.map((q) => ({ lat: q.lat, lon: q.lng })) }
}
const b = box(51.5, -0.1, 20, "Test House")
const g = geometryOf(b)
check("a closed way is an area", g.kind === "area")
check("a pin inside is 0 m away", measure(g, 51.5, -0.1).metres === 0 && measure(g, 51.5, -0.1).inside)
const east = planeAbout({ lat: 51.5, lng: -0.1 }).toLL({ x: 50, y: 0 })
check("a pin 50 m east of the middle is 30 m from the wall", near(measure(g, east.lat, east.lng).metres, 30, 0.2), measure(g, east.lat, east.lng).metres)
// A relation whose outer ring is split over two ways that are never joined.
const ring = b.geometry
const rel = { type: "relation", id: 2, tags: { name: "Split" }, members: [
  { type: "way", role: "outer", geometry: ring.slice(0, 3) },
  { type: "way", role: "outer", geometry: ring.slice(2) },
] }
check("a relation split across ways still has an inside", measure(geometryOf(rel), 51.5, -0.1).inside)
check("a node is a point", geometryOf({ type: "node", id: 3, lat: 51.5, lon: -0.1, tags: { name: "x" } }).kind === "point")

group("which pins are compared")
const pins = candidatePins({ waypoints: [
  { id: "a", name: "Lifts — Barclay House", type: "lift", coordinates: { lat: 1, lng: 1 }, floor: 0 },
  { id: "b", name: "Main Entrance", type: "exit", coordinates: { lat: 1, lng: 1 }, floor: 0 },
  { id: "c", name: "Weston House", type: "department", coordinates: { lat: 1, lng: 1 }, floor: 2 },
  { id: "d", name: "Weston House", type: "department", coordinates: { lat: 1, lng: 1 }, floor: 0 },
  { id: "e", name: "Toilets", type: "toilet", coordinates: { lat: 1, lng: 1 }, floor: 0 },
] })
check("lifts, toilets and generic names are skipped", pins.length === 1, JSON.stringify(pins.map((p) => p.id)))
check("a repeated name keeps the ground floor's pin", pins[0]?.id === "d")

group("GOSH's Queen Square buildings")
// Where the street map has them. Nodes, because what was read off the
// screenshot is each marker's position, not the outline.
const STREET_MAP = {
  gosh: { elements: [
    { type: "node", id: 101, lat: 51.521753, lon: -0.121471, tags: { name: "Royal London Hospital for Integrated Medicine", amenity: "hospital" } },
    { type: "node", id: 102, lat: 51.521236, lon: -0.121234, tags: { name: "Barclay House", building: "yes" } },
    { type: "node", id: 103, lat: 51.521448, lon: -0.121178, tags: { name: "Paul O'Gorman Patient Hotel", tourism: "hotel" } },
    // Historic England list entry 1245486, the former Italian Hospital.
    { type: "node", id: 104, lat: 51.5209, lon: -0.1215, tags: { name: "Sight and Sound Centre", old_name: "Italian Hospital" } },
    { type: "node", id: 105, lat: 51.522519, lon: -0.121695, tags: { name: "Children's Hospital School at Great Ormond Street and UCLH", amenity: "school" } },
    // Decoys: a namesake across town, and a name every hospital has.
    { type: "node", id: 106, lat: 51.54, lon: -0.14, tags: { name: "Barclay House" } },
    { type: "node", id: 107, lat: 51.5222, lon: -0.1201, tags: { name: "Main Entrance", entrance: "main" } },
  ] },
}
// The pins as they were before the fix (git history of src/lib/venues/gosh.ts).
const before = { slug: "gosh", waypoints: [
  { id: "rlhim", name: "Royal London Hospital for Integrated Medicine", type: "other", floor: 0, coordinates: { lat: 51.521856, lng: -0.120584 } },
  { id: "barclay-house", name: "Barclay House", type: "other", floor: 0, coordinates: { lat: 51.521855, lng: -0.119895 } },
  { id: "patient-hotel", name: "Patient Hotel", type: "other", floor: 1, coordinates: { lat: 51.521754, lng: -0.120226 } },
  { id: "sight-and-sound-entrance", name: "Sight and Sound Centre", type: "exit", floor: 0, coordinates: { lat: 51.521617, lng: -0.120657 } },
  { id: "main-entrance", name: "Main Entrance", type: "exit", floor: 0, coordinates: { lat: 51.5233, lng: -0.1199 } },
] }
const old = matchVenue(before, STREET_MAP.gosh.elements)
const d = (r, id) => r.matches.find((m) => m.waypoint === id)?.distanceM ?? NaN
check("the old Barclay House pin is ~119 m out", near(d(old, "barclay-house"), 119, 4), d(old, "barclay-house"))
check("the old RLHIM pin is ~63 m out", near(d(old, "rlhim"), 63, 4), d(old, "rlhim"))
check("the old patient hotel pin is ~74 m out", near(d(old, "patient-hotel"), 74, 4), d(old, "patient-hotel"))
check("the old Sight and Sound pin is ~99 m out", near(d(old, "sight-and-sound-entrance"), 99, 4), d(old, "sight-and-sound-entrance"))
check("all four are flagged", old.matches.filter((m) => m.flagged).length === 4, JSON.stringify(old.matches.map((m) => [m.waypoint, m.distanceM])))
check("the namesake across town is not the match", old.matches.find((m) => m.waypoint === "barclay-house")?.osm.id === "n102")
check("'Main Entrance' is not compared", !old.matches.some((m) => m.waypoint === "main-entrance"))
check("the verdict is pins-off", old.verdict === "pins-off", old.verdict)

const gosh = loadVenues(readFileSync("src/lib/venues/gosh.ts", "utf8"))[0]
const now = matchVenue(gosh, STREET_MAP.gosh.elements)
for (const id of ["rlhim", "barclay-house", "patient-hotel", "sight-and-sound-entrance", "school"]) {
  check(`now: ${id} is within 25 m of the street map's`, d(now, id) <= 25, `${d(now, id)} m`)
}
check("now: the verdict is ok", now.verdict === "ok", JSON.stringify(now.matches.map((m) => [m.waypoint, m.distanceM])))

group("a plan that is off as a whole")
// Five buildings, and a venue whose pins are all shifted 40 m south-west and
// turned 10° about their middle: a placement fault, which the fit should name.
const origin = { lat: 51.5, lng: -0.1 }
const P = planeAbout(origin)
const spots = [[-80, -60], [90, -50], [70, 80], [-60, 90], [0, 0]]
const names = ["Alpha House", "Bravo Block", "Charlie Pavilion", "Delta Wing", "Echo Building"]
const elements = spots.map(([x, y], i) => box(P.toLL({ x, y }).lat, P.toLL({ x, y }).lng, 6, names[i], 10 + i))
const turn = (10 * Math.PI) / 180
const misplaced = { slug: "test", waypoints: spots.map(([x, y], i) => {
  // turn clockwise by 10° then shift 40 m towards 225°
  const xr = x * Math.cos(turn) + y * Math.sin(turn), yr = -x * Math.sin(turn) + y * Math.cos(turn)
  const q = P.toLL({ x: xr - 28.3, y: yr - 28.3 })
  return { id: `w${i}`, name: names[i], type: "department", floor: 0, coordinates: { lat: q.lat, lng: q.lng } }
}) }
const off = matchVenue(misplaced, elements)
check("every pin matched", off.matches.length === 5)
check("the verdict is plan-off", off.verdict === "plan-off", `${off.verdict} ${JSON.stringify(off.fit)}`)
check("the fit says ~40 m", near(off.fit.shiftM, 40, 3), off.fit.shiftM)
check("towards the north-east, undoing the south-west shift", near(off.fit.shiftBearing, 45, 6), off.fit.shiftBearing)
check("and a turn of ~10° anticlockwise to undo it", near(off.fit.turnDeg, -10, 1.5), off.fit.turnDeg)
check("after the fit nothing is far out", off.fit.worstAfterM < 8, off.fit.worstAfterM)
check("fewer than three matches give no fit", placementFit(off.matches.slice(0, 2)) === null)

group("the stored report re-checks offline")
const again = matchVenue(before, elementsFromReport(old))
check("same matches from the stored geometry", again.matches.length === old.matches.length)
check("same distances", again.matches.every((m) => near(m.distanceM, d(old, m.waypoint), 0.2)))
const offAgain = matchVenue(misplaced, elementsFromReport(off))
check("areas survive the round trip", offAgain.matches.every((m, i) => near(m.distanceM, off.matches[i].distanceM, 0.2)))

report()
