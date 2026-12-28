// Checks Visiting / Working here (src/lib/audience.ts): what each is shown,
// and that a hospital's "Staff only" setting is kept through its map edits.
//
// Run: node scripts/lib-test/audience.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const SRC = new URL("../../src/lib/", import.meta.url)
const { isStaffOnlyPlace, placesFor, quickPlacesFor } = await import(fileURLToPath(new URL("audience.ts", SRC)))
const E = await import(fileURLToPath(new URL("official-edits.ts", SRC)))
const { GOSH_VENUE } = await import(fileURLToPath(new URL("venues/gosh.ts", SRC)))
const { ST_THOMAS_HOSPITAL_VENUE } = await import(fileURLToPath(new URL("venues/st-thomas-hospital.ts", SRC)))
const { listPublicVenues } = await import(fileURLToPath(new URL("venues/index.ts", SRC)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const wp = (name, type = "other", extra = {}) => ({ id: name, name, type, floor: 0, coordinates: { lat: 51.5, lng: -0.1 }, ...extra })

group("which places are for staff")
{
  for (const n of ["Doctor's Mess", "Loading Bay", "On-call Room", "Staff Changing Room", "Plant Room", "Medical Records"]) check(`${n} is staff only`, isStaffOnlyPlace(wp(n)))
  for (const n of ["Kangaroo Ward", "Main Reception", "The Lagoon", "PALS", "Parents' Kitchen", "Pharmacy"]) check(`${n} is for everyone`, !isStaffOnlyPlace(wp(n)))
  check("the hospital's word wins: marked open", !isStaffOnlyPlace(wp("Staff Restaurant", "canteen", { staffOnly: false })))
  check("the hospital's word wins: marked staff only", isStaffOnlyPlace(wp("Seminar Room 4", "other", { staffOnly: true })))
  const all = [wp("Kangaroo Ward", "ward"), wp("Doctor's Mess")]
  check("visitors are not shown staff places", placesFor("visiting", all).length === 1)
  check("people working here see everything", placesFor("working", all).length === 2)
}

group("quick buttons")
{
  const visit = quickPlacesFor("visiting", GOSH_VENUE.waypoints, GOSH_VENUE.quickAccess).map((w) => w.name)
  check("GOSH visitors: the hospital's own list first", visit[0] === "Main Entrance" && visit.includes("The Lagoon"), visit)
  check("GOSH visitors: nothing staff only", !visit.some((n) => isStaffOnlyPlace({ name: n })))
  const work = quickPlacesFor("working", ST_THOMAS_HOSPITAL_VENUE.waypoints).map((w) => w.name)
  check("St Thomas' staff: work places, not the café first", work.length >= 3 && !/caf/i.test(work[0] ?? ""), work)
  check("at most eight", work.length <= 8 && visit.length <= 8)
}

group("a hospital's Staff only setting is kept")
{
  const change = E.parsePlaceChange({ staffOnly: true })
  check("a change can set it", change?.staffOnly === true)
  check("anything else is refused", E.parsePlaceChange({ staffOnly: "yes" }) === null)
  const after = E.changedPlace({ name: "Seminar Room", type: "other", coordinates: { lat: 51.5, lng: -0.1 }, floor: 0, description: null }, change)
  check("and is stored with the place", after.staffOnly === true)
  const kept = E.changedPlace({ ...after }, { name: "Seminar Room 2" })
  check("a later rename keeps it", kept.staffOnly === true)
}

group("never hidden from families (found across every mapped hospital)")
{
  for (const n of [
    "Delivery Suite", "Delivery Suite (Labour)", "Baby Changing Room", "Mortuary & Bereavement Services", "Mortuary and Chapel of Rest",
    "Book Store", "Retail Store", "Staff & Visitors Car Park", "Cityside Restaurant (Staff and Public)", "Yellow Car Park (Staff and Patients)",
    "Covid Medicine Delivery Unit", "GP On Call Centre", "Prayer Room Restaurant Shop Mortuary", "Security Office", "Family Accommodation",
  ]) check(`${n} is for everyone`, !isStaffOnlyPlace(wp(n)))
  for (const n of ["Staff Car Park", "Loading Bay", "Central Stores", "Estates Department", "On Call Accommodation", "Energy Centre", "Residences 1 to 5 (Accommodation)"])
    check(`${n} is staff only`, isStaffOnlyPlace(wp(n)))
}

group("quick buttons point at places, the right ones")
{
  const at = (role, places) => quickPlacesFor(role, places.map((n) => wp(n.name ?? n, n.type ?? "other")), [], 8, "Test Hospital").map((w) => w.name)
  const staff = at("working", ["Visitor / Patient / A&E / AMU Car Park D", "A&E drop-off area", "Emergency Department", "Lecture Theatre", "Main Theatres", "Baby Change Facilities", "MRI Entrance 1", "MRI Scanner"])
  check("A&E is the department, not a car park or drop-off", staff.includes("Emergency Department") && !staff.some((n) => /car park|drop-off/i.test(n)), staff)
  check("a lecture theatre is not an operating theatre", staff.includes("Main Theatres") && !staff.includes("Lecture Theatre"))
  check("baby change is not estates", !staff.includes("Baby Change Facilities"))
  check("an entrance is not the MRI scanner", !staff.includes("MRI Entrance 1"))
  const visit = at("visiting", ["Main Entrance", "Cycle parking — Main entrance (12 spaces)", "Visitors Car Park", "Key to Main Symbols", "Solihull Hospital Site map", "G 1 Gg 1 1 G 1 G 1 Gg", "Test Hospital"])
  check("visitors' car park, not the cycle stand", visit.includes("Visitors Car Park") && !visit.some((n) => /cycle/i.test(n)), visit)
  check("no map keys, site-map titles, garbled labels or the hospital's own name", !visit.some((n) => /key to|site map|Gg|^Test Hospital$/.test(n)), visit)
}

group("every mapped hospital")
{
  const hospitals = listPublicVenues().filter((v) => v.category === "hospital" && (v.waypoints?.length ?? 0) > 0)
  const places = hospitals.flatMap((v) => v.waypoints)
  const hidden = places.filter((w) => isStaffOnlyPlace(w)).length
  check(`${hospitals.length} hospitals: under 3% of places hidden from visitors`, hidden / places.length < 0.03, `${hidden} of ${places.length}`)
  const bad = hospitals.flatMap((v) => quickPlacesFor("visiting", v.waypoints, v.quickAccess ?? [], 8, v.name).filter((w) => isStaffOnlyPlace(w)).map((w) => `${v.name}: ${w.name}`))
  check("no staff-only place among any hospital's visitor buttons", bad.length === 0, bad)
  const empty = hospitals.filter((v) => v.waypoints.length >= 30 && quickPlacesFor("working", v.waypoints, v.quickAccess ?? [], 8, v.name).length === 0).map((v) => v.name)
  check("every well-mapped hospital has staff buttons", empty.length === 0, empty)
}

report()
