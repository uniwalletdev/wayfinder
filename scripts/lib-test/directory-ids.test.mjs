// Checks the NHS directory's ids stay put when one of Findway's maps takes a
// hospital over (src/lib/venues/directory-moved.json, nhs-hospitals.ts), and
// that the pipeline numbers them as the app does (scripts/nhs/lib/directory-ids.mjs).
//
// A directory id is what a phone saves for the hospital last opened and what
// a shared link carries. Taking a row out used to hand its id to the next
// hospital of the same name, and leave the old id opening nothing: "That place
// isn't available here".
//
// Run: node scripts/lib-test/directory-ids.test.mjs
import { register } from "node:module"
import { readFileSync } from "node:fs"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const { NHS_HOSPITAL_VENUES } = await import("../../src/lib/venues/nhs-hospitals.ts")
const { MOVED_DIRECTORY_IDS, movedDirectoryVenue } = await import("../../src/lib/venues/directory-moved.ts")
const { VENUE_LOADERS } = await import("../../src/lib/venues/catalog-data.ts")
const { directoryIds, readDirectoryRows, movedByRefresh, readMoved } = await import("../nhs/lib/directory-ids.mjs")
const { group, check, report } = await import("../nhs/test/harness.mjs")

const rows = readDirectoryRows(readFileSync(new URL("../../src/lib/venues/nhs-hospitals-data.ts", import.meta.url), "utf8"))
const byOds = new Map(NHS_HOSPITAL_VENUES.map((v) => [v.odsCode, v.id]))

group("the app and the pipeline number the directory alike")
{
  const js = directoryIds(rows, MOVED_DIRECTORY_IDS)
  check("one id per row", js.length === NHS_HOSPITAL_VENUES.length && rows.length === NHS_HOSPITAL_VENUES.length)
  const differ = js.filter((id, i) => id !== NHS_HOSPITAL_VENUES[i].id)
  check("the same ids", differ.length === 0, differ.slice(0, 5).join(", "))
  check("every id once", new Set(js).size === js.length)
}

group("a moved id is never given to another row")
{
  const reused = NHS_HOSPITAL_VENUES.filter((v) => MOVED_DIRECTORY_IDS.has(v.id)).map((v) => v.id)
  check("no row carries one", reused.length === 0, reused.join(", "))
  check("Tunbridge Wells' Homeopathic Hospital keeps -3 when Great Ormond Street's -2 left", byOds.get("RX2YN") === "nhs-homeopathic-hospital-3", byOds.get("RX2YN"))
  check("the ENT hospital keeps its id at its new address", byOds.get("RRVRN") === "nhs-royal-national-throat-nose-ear-hospital")
  check("so does the Eastman Dental Hospital", byOds.get("RRVE1") === "nhs-the-eastman-dental-hospital")
  check("no moved hospital is still in the directory", Object.values(readMoved().ids).every((m) => !byOds.has(m.ods)))
}

group("every moved id opens a map, at a place that map has")
{
  for (const [id, to] of Object.entries(readMoved().ids)) {
    if (to.closed) {
      check(`${id}: kept for a closed hospital, opens nothing`, !to.venue && movedDirectoryVenue(id) === null)
      continue
    }
    const load = VENUE_LOADERS[to.venue]
    if (!load) {
      check(`${id}: ${to.venue} is a map`, false)
      continue
    }
    if (!to.place) {
      check(`${id} -> ${to.venue}`, true)
      continue
    }
    const venue = await load()
    check(`${id} -> ${to.venue} at ${to.place}`, venue.waypoints.some((w) => w.id === to.place))
  }
  check("the RLHIM's old directory entries open its own map", movedDirectoryVenue("nhs-homeopathic-hospital-2")?.venue === "royal-london-hospital-for-integrated-medicine" && movedDirectoryVenue("nhs-the-royal-london-hospital-for-integrated-medicine")?.venue === "royal-london-hospital-for-integrated-medicine")
  check("a building opens its map at the building", movedDirectoryVenue("nhs-university-college-hospital-elizabeth-garrett-anderson-wing")?.place === "elizabeth-garrett-anderson-wing")
  check("an id that never moved, and none, are not moved", movedDirectoryVenue("nhs-the-eastman-dental-hospital") === null && movedDirectoryVenue(null) === null && movedDirectoryVenue("constructor") === null)
}

group("a refresh that takes a row out records where its id goes")
{
  const before = [{ name: "St Ann's Hospital", ods: "A1" }, { name: "St Ann's Hospital", ods: "B2" }, { name: "Elsewhere Hospital", ods: "C3" }, { name: "Elsewhere Hospital", ods: "D4" }]
  const { gone, shifted } = movedByRefresh(before, [before[1], before[3]], new Set(), (ods) => (ods === "A1" ? { venue: "st-anns-map" } : null))
  check("the first St Ann's goes to its map", gone.some((g) => g.id === "nhs-st-anns-hospital" && g.to?.venue === "st-anns-map"))
  check("a closed hospital goes nowhere", gone.some((g) => g.id === "nhs-elsewhere-hospital" && g.to === null))
  check("nothing else is said to go", gone.length === 2)
  check("and no hospital still listed changes id", shifted.length === 0, JSON.stringify(shifted))
  check("the second St Ann's keeps -2", directoryIds([before[1]], new Set(["nhs-st-anns-hospital"]))[0] === "nhs-st-anns-hospital-2")
  const ahead = movedByRefresh([before[1]], [{ name: "St Ann's Hospital", ods: "Z9" }, before[1]], new Set(["nhs-st-anns-hospital"]), () => null)
  check("a new hospital sorting ahead of one of the same name is reported", ahead.shifted.length === 1 && ahead.shifted[0].from === "nhs-st-anns-hospital-2" && ahead.shifted[0].to === "nhs-st-anns-hospital-3")
}

report()
