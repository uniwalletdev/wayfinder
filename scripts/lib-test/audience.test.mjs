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

report()
