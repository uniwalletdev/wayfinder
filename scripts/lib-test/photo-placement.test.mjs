// Checks how a visitor's photo of a wall map is lined up with a hospital's map
// (src/lib/photo-placement.ts): from names it shares with places already on
// the map, trusted only when at least three agree.
//
// Run: node scripts/lib-test/photo-placement.test.mjs
import { register } from "node:module"
import assert from "node:assert/strict"
import test from "node:test"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const { placePhotoLabels, placeByCorners, imageSize, normaliseName, handStartCorners } = await import("../../src/lib/photo-placement.ts")
const { placedPlanPoint, projectPlanPoint } = await import("../../src/lib/plan-georeference.ts")

const centre = { lat: 51.4985, lng: -0.1188 }
// Where the photo really sits: 200 m across, turned 15°, a 3:2 photo.
const truth = { center: { lat: 51.4987, lng: -0.1185 }, spanM: 200, rotation: 15, residualM: 0, points: 2 }
const aspect = 1.5
const world = (x, y) => placedPlanPoint(truth, aspect, x, y)
const metres = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180))

// On the map already: four places the photo also shows, plus others.
const place = (id, name, type, coordinates, floor, editable = true) => ({ id, name, type, coordinates, floor, editable })
const known = [
  place("w1", "Becket Ward", "ward", world(0.2, 0.3), 2),
  place("w2", "Florence Ward", "ward", world(0.8, 0.25), 2),
  place("w3", "Day Surgery Unit", "department", world(0.5, 0.8), 2),
  place("w4", "Lift C", "lift", world(0.35, 0.6), 0),
  place("w5", "Main Entrance", "exit", { lat: 51.4979, lng: -0.1196 }, 0),
  place("w6", "Pharmacy", "pharmacy", { lat: 51.4981, lng: -0.119 }, 0),
  // Same name as one on the photo, far off the site: must be outvoted.
  place("w7", "Gassiot House", "department", { lat: 51.5049, lng: -0.1049 }, 1),
]

// What the reader found on the photo, a little off where the labels sit.
const labels = [
  { name: "Becket Ward", type: "ward", x: 0.205, y: 0.296 },
  { name: "Florence ward", type: "ward", x: 0.797, y: 0.254 },
  { name: "Day Surgery Unit", type: "department", x: 0.5, y: 0.805 },
  { name: "Lift C", type: "lift", x: 0.35, y: 0.6 },
  { name: "Gassiot House", type: "department", x: 0.1, y: 0.9 },
  // New: should be placed where the photo shows them.
  { name: "Cardiac Investigations", type: "department", x: 0.65, y: 0.55 },
  { name: "Toilets", type: "toilet", x: 0.4, y: 0.62 },
  // Already on the map close by under a longer name: not added again.
  { name: "Becket", type: "ward", x: 0.21, y: 0.31 },
]

test("lines a photo up from the names it shares with the map", () => {
  const r = placePhotoLabels(labels, known, aspect, centre)
  assert.equal(r.placed, true, r.reason)
  assert.equal(r.anchors.length, 4, "the four names in the right places")
  assert.ok(!r.anchors.some((a) => a.name === "Gassiot House"), "the one somewhere else is left out")
  assert.ok(Math.abs(r.spanM - 200) < 10, `span ${r.spanM}`)
  const cardiac = r.places.find((p) => p.name === "Cardiac Investigations")
  assert.ok(cardiac && metres(cardiac.coordinates, world(0.65, 0.55)) < 5, "a new place lands where the photo shows it")
  assert.ok(r.places.some((p) => p.name === "Toilets"))
  assert.ok(!r.places.some((p) => p.name === "Becket"), "a twin of a place on the map is not added")
  assert.ok(!r.places.some((p) => p.name === "Becket Ward"), "a place on the map is not added again")
})

test("puts new places on the floor the anchors are on, not the lift's", () => {
  const r = placePhotoLabels(labels, known, aspect, centre)
  assert.equal(r.floor, 2)
  assert.ok(r.places.every((p) => p.floor === 2))
})

test("does not guess from two shared names", () => {
  const r = placePhotoLabels(labels.slice(0, 2).concat(labels.slice(5)), known, aspect, centre)
  assert.equal(r.placed, false)
  assert.match(r.reason, /Only 2 names/)
  assert.equal(r.places.length, 0)
  assert.ok(r.unplaced.includes("Cardiac Investigations"))
})

test("does not guess for a hospital with nothing on its map", () => {
  const r = placePhotoLabels(labels, [], aspect, centre)
  assert.equal(r.placed, false)
  assert.match(r.reason, /no places on its map/)
})

test("does not trust shared names that disagree", () => {
  // Four shared names, each somewhere unrelated.
  const scattered = known.slice(0, 4).map((k, i) => ({ ...k, coordinates: { lat: centre.lat + (i % 2 ? 0.003 : -0.002) * (i + 1), lng: centre.lng + (i % 3 ? 0.004 : -0.003) * (i + 1) } }))
  const r = placePhotoLabels(labels, scattered, aspect, centre)
  assert.equal(r.placed, false)
})

test("names compare without case, accents or punctuation", () => {
  assert.equal(normaliseName("St Thomas’ A&E"), normaliseName("st thomas a and e"))
  assert.equal(normaliseName("The Evelina"), "evelina")
})

test("reads an image's size from its first bytes", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAADUlEQVR42mNkYGD4zwAAAgQBAN9XW8cAAAAASUVORK5CYII=", "base64")
  assert.deepEqual(imageSize(png), { width: 3, height: 2 })
  // SOI, an APP0 segment, then SOF0 for 2400 × 1800.
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x07, 0x08, 0x09, 0x60, 0x03, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(imageSize(jpeg), { width: 2400, height: 1800 })
  assert.equal(imageSize(Uint8Array.from([1, 2, 3])), null)
})

test("a better photo moves a place that is drawn elsewhere on it, and renames one on the same spot", () => {
  const map = [
    ...known,
    // On the map 60 m from where the photo draws it: an updated map.
    place("w8", "Sexual Health Clinic", "department", world(0.3, 0.45), 2),
    // On the spot the photo calls "Cardiac Investigations".
    place("w9", "ECG", "department", world(0.65, 0.552), 2),
  ]
  const photo = [...labels, { name: "Sexual Health Clinic", type: "department", x: 0.6, y: 0.3 }]
  const r = placePhotoLabels(photo, map, aspect, centre)
  assert.equal(r.placed, true, r.reason)
  assert.equal(r.photoBetter, true, r.verdict)
  const move = r.updates.find((u) => u.placeId === "w8")
  assert.ok(move && move.change.coordinates && metres(move.change.coordinates, world(0.6, 0.3)) < 5, "moved to where the photo has it")
  assert.equal(move.before.name, "Sexual Health Clinic")
  const rename = r.updates.find((u) => u.placeId === "w9")
  assert.deepEqual(rename?.change, { name: "Cardiac Investigations" }, "renamed rather than a second place on the spot")
  assert.ok(!r.places.some((p) => p.name === "Cardiac Investigations"))
})

test("a place the hospital edited itself is never moved by a photo", () => {
  const map = [...known, place("o1", "Sexual Health Clinic", "department", world(0.3, 0.45), 2, false)]
  const photo = [...labels, { name: "Sexual Health Clinic", type: "department", x: 0.6, y: 0.3 }]
  const r = placePhotoLabels(photo, map, aspect, centre)
  assert.ok(!r.updates.some((u) => u.placeId === "o1"))
  assert.ok(r.differs.some((d) => d.name === "Sexual Health Clinic"), "listed as differing, kept as the hospital has it")
})

test("where the map has more than the photo, the map is the better one", () => {
  // Twenty more places on the map in the ground the photo covers.
  const busy = [...known]
  for (let i = 0; i < 20; i++) busy.push(place(`b${i}`, `Room ${i + 100}`, "other", world(0.1 + (i % 5) * 0.2, 0.15 + Math.floor(i / 5) * 0.2), 2))
  const r = placePhotoLabels(labels, busy, aspect, centre)
  assert.equal(r.placed, true, r.reason)
  assert.equal(r.photoBetter, false, r.verdict)
  assert.match(r.verdict, /the map is kept/)
  assert.ok(r.places.some((p) => p.name === "Cardiac Investigations"), "what the map is missing is still added")
})

test("a far-off place of the same name is kept, not moved", () => {
  const r = placePhotoLabels(labels, known, aspect, centre)
  assert.ok(!r.updates.some((u) => u.placeId === "w7"))
  assert.ok(r.differs.some((d) => d.name === "Gassiot House"))
})

test("placed by hand: every name where the photo puts it within the corners", () => {
  const corners = { topLeft: { lat: 51.5, lng: -0.12 }, bottomRight: { lat: 51.498, lng: -0.116 } }
  const photo = [
    { name: "Car Park A", type: "other", x: 0, y: 0 },
    { name: "Main Entrance", type: "exit", x: 1, y: 1 },
    { name: "Pharmacy", type: "pharmacy", x: 0.5, y: 0.5 },
    { name: "pharmacy", type: "pharmacy", x: 0.51, y: 0.5 },
    { name: "Mortuary", type: "other", x: 0.25, y: 0.75 },
  ]
  const r = placeByCorners(photo, [{ name: "Main entrance" }], corners, 0)
  assert.ok(!("error" in r))
  assert.deepEqual(r.already, ["Main Entrance"], "already on the map: not added again")
  assert.deepEqual(r.places.map((p) => p.name), ["Car Park A", "Pharmacy", "Mortuary"], "a name read twice is added once")
  assert.deepEqual(r.places[0].coordinates, { lat: 51.5, lng: -0.12 })
  assert.deepEqual(r.places[1].coordinates, { lat: 51.499, lng: -0.118 })
  assert.deepEqual(r.places[2].coordinates, { lat: 51.4985, lng: -0.119 })
  assert.ok(r.places.every((p) => p.floor === 0))
})

test("placed by hand: corners crossed, tiny or town-sized are refused", () => {
  const at = (lat, lng) => ({ lat, lng })
  assert.deepEqual(placeByCorners([], [], { topLeft: at(51.498, -0.12), bottomRight: at(51.5, -0.116) }, 0), { error: "too_small" })
  assert.deepEqual(placeByCorners([], [], { topLeft: at(51.5, -0.12), bottomRight: at(51.49999, -0.11999) }, 0), { error: "too_small" })
  assert.deepEqual(placeByCorners([], [], { topLeft: at(51.6, -0.2), bottomRight: at(51.5, -0.1) }, 0), { error: "too_big" })
})

test("placing by hand starts at where the photo was taken", () => {
  const takenAt = { lat: 51.4991, lng: -0.1179, offM: 90 }
  // "You are here" on the photo lands on where it was taken.
  const c = handStartCorners({ centre, aspect: 1.5, spanM: 300, takenAt, youAreHere: { x: 0.2, y: 0.8 } })
  assert.ok(metres(projectPlanPoint(c, 0.2, 0.8), takenAt) < 0.5)
  assert.ok(Math.abs(metres(c.topLeft, { lat: c.topLeft.lat, lng: c.bottomRight.lng }) - 300) < 1)
  // No mark read: the photo's middle is there.
  const m = handStartCorners({ centre, aspect: 1.5, spanM: 300, takenAt, youAreHere: null })
  assert.ok(metres(projectPlanPoint(m, 0.5, 0.5), takenAt) < 0.5)
  // Taken far off: over the hospital instead; nothing known: no start.
  const far = handStartCorners({ centre, aspect: 1.5, spanM: 300, takenAt: { ...takenAt, offM: 4200 }, youAreHere: { x: 0.2, y: 0.8 } })
  assert.ok(metres(projectPlanPoint(far, 0.5, 0.5), centre) < 0.5)
  assert.equal(handStartCorners({ centre: null, aspect: 1.5, spanM: 300, takenAt: null }), null)
  // Findway does not know where the hospital is: where the photo was taken will do.
  const only = handStartCorners({ centre: null, aspect: 0, spanM: 300, takenAt: { ...takenAt, offM: null } })
  assert.ok(metres(projectPlanPoint(only, 0.5, 0.5), takenAt) < 0.5)
})

