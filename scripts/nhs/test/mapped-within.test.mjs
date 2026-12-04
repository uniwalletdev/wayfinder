// Checks data/mapped-within.json, the hospitals mapped as part of another
// Findway map: each names a map and a place that map has, and none still has
// an empty pin of its own in the directory.
//
// Run: node scripts/nhs/test/mapped-within.test.mjs
import { readFileSync } from "node:fs"
import { readMappedWithin, placeIn } from "../lib/within.mjs"
import { group, check, report } from "./harness.mjs"

const directory = readFileSync(new URL("../../../src/lib/venues/nhs-hospitals-data.ts", import.meta.url), "utf8")
const corrections = JSON.parse(readFileSync(new URL("../../../data/site-corrections.json", import.meta.url), "utf8")).sites

group("every hospital mapped within another map")
for (const w of readMappedWithin()) {
  let at = null
  try {
    at = placeIn(w.venue, w.place)
  } catch {}
  check(`${w.name}: ${w.venue} has ${w.place}`, !!at)
  for (const ods of w.ods) check(`${w.name}: no directory pin for ${ods}`, !directory.includes(`"${ods}"`))
  check(`${w.name}: not also corrected as a hospital of its own`, w.ods.every((ods) => !corrections[ods]))
}

group("corrected hospitals are where the correction puts them")
for (const [ods, fix] of Object.entries(corrections)) {
  const row = directory.match(new RegExp(`\\["[^\\n]*", ([\\d.-]+), ([\\d.-]+), "${ods}", "([^"]*)"\\]`))
  check(`${fix.name} is in the directory`, !!row)
  if (row) check(`${fix.name} at ${fix.postcode}`, Math.abs(+row[1] - fix.lat) < 1e-5 && Math.abs(+row[2] - fix.lng) < 1e-5 && row[3] === fix.postcode, row[0])
}

report()
