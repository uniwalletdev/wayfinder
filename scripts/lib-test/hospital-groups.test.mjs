// Checks the hospital groups (src/lib/hospital-groups.ts and the generated
// src/lib/venues/hospital-groups-data.ts): the London trusts hold their own
// hospitals and not others' they hold clinics in, hospitals near someone are
// gathered into their trust's card, and a search names a group.
//
// Run: node scripts/lib-test/hospital-groups.test.mjs
import { register } from "node:module"
import assert from "node:assert/strict"
import test from "node:test"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const { HOSPITAL_GROUPS, NOT_SEPARATE_HOSPITALS } = await import("../../src/lib/venues/hospital-groups-data.ts")
const { indexGroups, groupNearby, matchGroups, badgeOf, keysOf } = await import("../../src/lib/hospital-groups.ts")
const { nearestHospitals } = await import("../../src/lib/explore.ts")
const { NHS_HOSPITAL_VENUES } = await import("../../src/lib/venues/nhs-hospitals.ts")
const { MAPPED_VENUE_SUMMARIES } = await import("../../src/lib/venues/catalog-data.ts")

const byShort = (s) => HOSPITAL_GROUPS.find((g) => g.short === s)
const names = (g) => g.members.map((m) => m.name)

test("UCLH holds its own hospitals, not the ones it runs clinics in", () => {
  const g = byShort("UCLH")
  assert.ok(g)
  for (const n of ["University College Hospital", "National Hospital for Neurology and Neurosurgery", "Hospital for Tropical Diseases"]) assert.ok(names(g).includes(n), n)
  for (const n of names(g)) assert.doesNotMatch(n, /outreach|portland|london bridge|harefield|wellington/i)
})

test("the London trusts", () => {
  assert.deepEqual(names(byShort("Barts Health")).sort(), ["Mile End Hospital", "Newham Hospital", "St Bartholomew's Hospital", "The Royal London Hospital", "Whipps Cross Hospital"])
  assert.deepEqual(names(byShort("Royal Free London")).sort(), ["Barnet Hospital", "Chase Farm Hospital", "North Middlesex University Hospital", "Royal Free Hospital"])
  assert.ok(names(byShort("King's College Hospital")).includes("Princess Royal University Hospital"))
  assert.ok(!names(byShort("Guy's and St Thomas'")).includes("Princess Royal University Hospital"))
})

test("every group has two or more hospitals, each in one group", () => {
  const seen = new Set()
  for (const g of HOSPITAL_GROUPS) {
    assert.ok(g.members.length >= 2, g.short)
    assert.match(g.badge, /^[A-Z0-9]{2,3}$/)
    for (const m of g.members) {
      assert.ok(!seen.has(m.key), `${m.key} twice`)
      seen.add(m.key)
    }
  }
})

test("hospitals near Euston are gathered into their trusts' cards", () => {
  const venues = [...MAPPED_VENUE_SUMMARIES, ...NHS_HOSPITAL_VENUES.map((v) => ({ ...v, mapped: false }))]
  const byKey = new Map()
  for (const v of venues) for (const k of keysOf(v)) if (!byKey.has(k)) byKey.set(k, v)
  const here = { lat: 51.5246, lng: -0.1345 }
  const near = nearestHospitals(venues, here, { limit: 10 })
  const entries = groupNearby(near, indexGroups(HOSPITAL_GROUPS), byKey, here, new Set(NOT_SEPARATE_HOSPITALS))
  const first = entries[0]
  assert.equal(first.kind, "group")
  assert.equal(first.group.short, "UCLH")
  assert.equal(first.members[0].name, "University College Hospital")
  assert.ok(first.members.every((m) => m.venue), "every UCLH hospital opens")
  // No UCLH hospital also listed on its own, and no service unit.
  const singles = entries.filter((e) => e.kind === "hospital").map((e) => e.near.venue.name)
  assert.ok(!singles.some((n) => /university college hospital|outreach|\bEd\b/i.test(n)), singles.join(", "))
})

test("searching names a group", () => {
  assert.equal(matchGroups("barts", HOSPITAL_GROUPS)[0]?.short, "Barts Health")
  assert.equal(matchGroups("UCLH", HOSPITAL_GROUPS)[0]?.short, "UCLH")
  assert.equal(matchGroups("royal free", HOSPITAL_GROUPS)[0]?.short, "Royal Free London")
  assert.equal(matchGroups("imperial", HOSPITAL_GROUPS)[0]?.short, "Imperial College Healthcare")
  assert.deepEqual(matchGroups("x", HOSPITAL_GROUPS), [])
})

test("a hospital's own badge", () => {
  assert.equal(badgeOf("Great Ormond Street Hospital").letters, "GO")
  assert.equal(badgeOf("St Bartholomew's Hospital").letters, "BH")
  assert.equal(badgeOf("The Royal London Hospital").letters, "RL")
  assert.equal(badgeOf("Great Ormond Street Hospital").color, badgeOf("Great Ormond Street Hospital").color)
})
