// Checks what a phone may send as a photo map (src/lib/photo-map-input.ts,
// Snap the hospital map): a plan or places are needed, the venue id is
// checked, and limits are kept.
//
// Run: node scripts/lib-test/photo-maps.test.mjs
import { register } from "node:module"
import assert from "node:assert/strict"
import test from "node:test"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const { parsePhotoMap } = await import("../../src/lib/photo-map-input.ts")

const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
const plan = { floor: 0, label: "Ground", image: IMG, bounds: [[51.5, -0.13], [51.51, -0.12]] }
const place = { name: "Outpatients", type: "department", coordinates: { lat: 51.505, lng: -0.125 }, floor: 0 }

test("a plan with places is accepted", () => {
  const m = parsePhotoMap({ venueId: "nhs-university-college-hospital", venueName: "UCH", source: "ios", plans: [plan], places: [place], trails: [] })
  assert.ok(!("error" in m))
  assert.equal(m.plans.length, 1)
  assert.equal(m.places[0].name, "Outpatients")
  assert.equal(m.source, "ios")
})

test("nothing to add, or no hospital, is refused", () => {
  assert.deepEqual(parsePhotoMap({ venueId: "gosh", plans: [], places: [] }), { error: "empty" })
  assert.deepEqual(parsePhotoMap({ venueId: "../etc", places: [place] }), { error: "bad_venue" })
})

test("bad parts are dropped, limits kept", () => {
  const m = parsePhotoMap({
    venueId: "gosh",
    places: [place, { name: "", coordinates: { lat: 1, lng: 1 }, floor: 0 }, { name: "No place", floor: 0 }],
    plans: Array(6).fill(plan),
    source: "something",
  })
  assert.equal(m.places.length, 1)
  assert.equal(m.plans.length, 4)
  assert.equal(m.source, "web")
})

test("where a photo was taken: its own location, else the phone's, else none", () => {
  const photos = [IMG, IMG, IMG]
  const m = parsePhotoMap({
    venueId: "nhs-airedale-general-hospital",
    photos,
    takenAt: [{ lat: 53.8961, lng: -1.9564 }, null, { lat: 999, lng: 0 }],
    here: { lat: 53.8963, lng: -1.957, accuracy: 18.6 },
  })
  assert.deepEqual(m.plans[0].takenAt, { lat: 53.8961, lng: -1.9564, accuracyM: null, source: "photo", offM: null })
  assert.deepEqual(m.plans[1].takenAt, { lat: 53.8963, lng: -1.957, accuracyM: 19, source: "phone", offM: null })
  assert.equal(m.plans[2].takenAt.source, "phone")
  // A vague fix from the phone, or none, sends nothing.
  const vague = parsePhotoMap({ venueId: "gosh", photos: [IMG], here: { lat: 51.5, lng: -0.1, accuracy: 2000 } })
  assert.equal(vague.plans[0].takenAt, null)
  assert.equal(parsePhotoMap({ venueId: "gosh", photos: [IMG] }).plans[0].takenAt, null)
  assert.equal(parsePhotoMap({ venueId: "gosh", photos: [IMG], here: { lat: "51.5", lng: -0.1, accuracy: 5 } }).plans[0].takenAt, null)
})
