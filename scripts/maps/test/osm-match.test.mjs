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
  normaliseName, distinctiveWords, nameScore, nameFilterFor, namesOf, geometryOf, measure, candidatePins, matchVenue, placementFit, elementsFromReport, planeAbout,
} from "../lib/osm-match.mjs"

const near = (a, b, tol) => Math.abs(a - b) <= tol

group("names")
check("apostrophes and ampersands", normaliseName("Paul O'Gorman & Co") === "paul ogorman and co", normaliseName("Paul O'Gorman & Co"))
check("a leading 'the' goes", normaliseName("The Zayed Centre") === "zayed centre")
check("generic words are not distinctive", JSON.stringify(distinctiveWords("Main Entrance")) === "[]")
check("a building's own word is", JSON.stringify(distinctiveWords("Barclay House")) === '["barclay"]')
check("identical names score 3", nameScore("Barclay House", "Barclay House") === 3)
check("a pin's words inside a longer name score 2", nameScore("The Zayed Centre for Research", "Zayed Centre for Research into Rare Disease in Children") === 2)
check("a feature's whole name inside the pin's, plus a kind of place, scores 1", nameScore("Barclay House Reception", "Barclay House") === 1)
check("but not when the pin adds a name of its own", nameScore("Barclay House Archives", "Barclay House") === 0)
check("A&E is not a name", JSON.stringify(distinctiveWords("A&E drop-off area")) === "[]")
check("a car park is not the hospital it is named after", nameScore("Women's Patient Car Park", "Birmingham Women's Hospital") === 0)
check("a cycle park is not the sculpture beside it", nameScore("Lullaby Factory Cycle Parking", "Lullaby Factory") === 0)
check("a feature's longer name containing the pin's whole name scores 2", nameScore("Patient Hotel", "Paul O'Gorman Patient Hotel") === 2)
check("a generic name never matches", nameScore("Pharmacy", "Pharmacy") === 0)
check("different buildings do not match", nameScore("Barclay House", "Weston House") === 0)
check("a word inside a word does not count", nameScore("Rabbit", "Rabbitson House") === 0)
check("every name tag is read", JSON.stringify(namesOf({ name: "Sight and Sound Centre", old_name: "Italian Hospital;Ospedale Italiano" })) === '["Sight and Sound Centre","Italian Hospital","Ospedale Italiano"]')

group("what is asked of OpenStreetMap")
const filterVenue = { waypoints: [
  { id: "1", name: "Paul O'Gorman Patient Hotel", type: "other", floor: 0, coordinates: { lat: 1, lng: 1 } },
  { id: "2", name: "Women's Patient Car Park", type: "other", floor: 0, coordinates: { lat: 1, lng: 1 } },
  { id: "3", name: "Robert & Lisa Sainsbury wing", type: "department", floor: 0, coordinates: { lat: 1, lng: 1 } },
  { id: "4", name: "Lifts", type: "lift", floor: 0, coordinates: { lat: 1, lng: 1 } },
] }
const rx = new RegExp(nameFilterFor(filterVenue), "i")
check("finds a name with an apostrophe after its first letter", rx.test("Paul O'Gorman Patient Hotel"))
check("and one before a final s", rx.test("Birmingham Women's Hospital") && rx.test("Women’s Centre"))
check("and an ampersand spelled out", rx.test("Robert and Lisa Sainsbury Wing"))
check("but not names that share no word", !rx.test("Weston House") && !rx.test("Main Entrance"))
check("a venue with nothing to look for asks nothing", nameFilterFor({ waypoints: [{ id: "x", name: "Lifts", type: "lift", floor: 0, coordinates: { lat: 1, lng: 1 } }] }) === null)
check("the filter is plain letters, digits and the apostrophe class", /^[a-z0-9|'’?\[\]]+$/.test(nameFilterFor(filterVenue)), nameFilterFor(filterVenue))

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

group("which feature a pin is matched to")
const school = { slug: "s", waypoints: [{ id: "school", name: "School", type: "other", floor: 0, coordinates: { lat: 51.5, lng: -0.1 } }] }
const at = (dx, dy) => planeAbout({ lat: 51.5, lng: -0.1 }).toLL({ x: dx, y: dy })
const near99 = at(99, 0), far400 = at(400, 0)
const picked = matchVenue(school, [
  { type: "node", id: 1, lat: near99.lat, lon: near99.lng, tags: { name: "School" } },
  { type: "node", id: 2, lat: 51.5, lon: -0.1, tags: { name: "Children's Hospital School" } },
])
check("the nearest strong match wins over an identical name further off", picked.matches[0]?.osm.id === "n2", JSON.stringify(picked.matches[0]?.osm))
const tooFar = matchVenue(school, [{ type: "node", id: 3, lat: far400.lat, lon: far400.lng, tags: { name: "School" } }])
check("a namesake 400 m away is not a match", tooFar.matches.length === 0)
check("every feature a pin could match is kept for re-checking", picked.candidates.length === 2)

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
// Pins on the main site, which the fix did not move and which are right. With
// them the old venue looks as it did on the map: most pins on their buildings,
// four on the wrong block, which is a pins-off verdict, not a plan-off one.
const gosh = loadVenues(readFileSync("src/lib/venues/gosh.ts", "utf8"))[0]
const MAIN_SITE = { "zayed-centre": "Zayed Centre for Research into Rare Disease in Children", "lullaby-factory": "Lullaby Factory", "boiler-house": "Boiler House",
  "morgan-stanley-garden": "Morgan Stanley Garden", "octav-botnar-entrance": "Octav Botnar Wing", "vcb-car-park": "VCB Car Park" }
const mainPins = gosh.waypoints.filter((w) => w.id in MAIN_SITE)
check("the main-site pins are in the venue", mainPins.length === 6, mainPins.map((w) => w.id).join(","))
mainPins.forEach((w, i) => STREET_MAP.gosh.elements.push({ type: "node", id: 200 + i, lat: w.coordinates.lat, lon: w.coordinates.lng, tags: { name: MAIN_SITE[w.id] } }))

// The pins as they were before the fix (git history of src/lib/venues/gosh.ts).
const before = { slug: "gosh", waypoints: [
  ...mainPins,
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
check("the verdict is pins-off, not plan-off", old.verdict === "pins-off", `${old.verdict} ${JSON.stringify(old.fit)}`)
check("the placement as it was already had the main site right", old.fit === null || old.fit.onAsPlaced >= old.fit.onAfterFit, JSON.stringify(old.fit))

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
// The turn happens to carry one pin back near its building; the rest are off.
check("after the fit every pin is on its building, against at most one before", off.fit.onAfterFit === 5 && off.fit.onAsPlaced <= 1 && off.fit.rmsAfterM < 8, JSON.stringify(off.fit))
check("fewer than three matches give no fit", placementFit(off.matches.slice(0, 2)) === null)
// One wrong match: a pin named after a station half a kilometre away, which some
// site maps label. It must not stop the fit finding the plan's correction.
const station = P.toLL({ x: 250, y: 0 })
const withStation = matchVenue({ ...misplaced, waypoints: [...misplaced.waypoints, { id: "stn", name: "Foxtrot Station", type: "other", floor: 0, coordinates: { lat: 51.5, lng: -0.1 } }] },
  [...elements, { type: "node", id: 99, lat: station.lat, lon: station.lng, tags: { name: "Foxtrot Station" } }])
check("one wrong match does not hide the plan's correction", withStation.verdict === "plan-off" && near(withStation.fit.shiftM, 40, 4), JSON.stringify(withStation.fit))
check("and is left out of the fit", !withStation.fit.agreeing.includes("stn"))

group("a plan drawn far too big")
// Chelsea and Westminster's sheet covers about three times the ground: the
// centre is right, and every pin is pushed out from it, the wings 400 m and more.
const bigOrigin = { lat: 51.4843, lng: -0.1816 }
const B = planeAbout(bigOrigin)
const wings = [["Chelsea Wing", [-40, 0]], ["Kensington Wing", [0, 45]], ["Westminster Wing", [45, -10]], ["Lift Lobby Wing", [10, -50]], ["CW Medicines", [-20, -30]]]
const bigElements = wings.map(([name, [x, y]], i) => box(B.toLL({ x, y }).lat, B.toLL({ x, y }).lng, 8, name, 300 + i))
const tooBig = { slug: "big", floorPlans: [{ bounds: [[B.toLL({ x: -400, y: -550 }).lat, B.toLL({ x: -400, y: -550 }).lng], [B.toLL({ x: 400, y: 550 }).lat, B.toLL({ x: 400, y: 550 }).lng]] }],
  waypoints: wings.map(([name, [x, y]], i) => ({ id: `b${i}`, name, type: "department", floor: 0, coordinates: B.toLL({ x: x * 3.2, y: y * 3.2 }) })) }
const big = matchVenue(tooBig, bigElements)
check("identical two-word names match beyond 300 m when the plan reaches that far", big.matches.length === 5, big.matches.map((m) => `${m.name} ${m.distanceM}`).join("; "))
check("the verdict is plan-off", big.verdict === "plan-off", `${big.verdict} ${JSON.stringify(big.fit)}`)
check("and the fit shrinks the plan to about a third", big.fit && near(big.fit.scale, 1 / 3.2, 0.05), JSON.stringify(big.fit))
const oneWord = matchVenue({ slug: "w", waypoints: [{ id: "lib", name: "Library", type: "other", floor: 0, coordinates: B.toLL({ x: 0, y: 0 }) }] },
  [{ type: "node", id: 9, lat: B.toLL({ x: 450, y: 0 }).lat, lon: B.toLL({ x: 450, y: 0 }).lng, tags: { name: "Library" } }])
check("a one-word name is not matched that far", oneWord.matches.length === 0)

group("the stored report re-checks offline")
const again = matchVenue(before, elementsFromReport(old))
check("old reports, which kept each match's outline instead, still re-check",
  matchVenue(before, elementsFromReport({ matches: old.matches.map((m) => ({ ...m, geometry: old.candidates.find((c) => c.id === m.osm.id).geometry })) })).matches.length === old.matches.length)
check("same matches from the stored geometry", again.matches.length === old.matches.length)
check("same distances", again.matches.every((m) => near(m.distanceM, d(old, m.waypoint), 0.2)))
const offAgain = matchVenue(misplaced, elementsFromReport(off))
check("areas survive the round trip", offAgain.matches.every((m, i) => near(m.distanceM, off.matches[i].distanceM, 0.2)))

report()
