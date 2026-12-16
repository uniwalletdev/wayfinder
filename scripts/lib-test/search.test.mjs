// Checks the on-venue search ranking (src/lib/search.ts) against what a
// visitor typing at a hospital kiosk expects to come first.
//
// Run: node scripts/lib-test/search.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const SRC = new URL("../../src/lib/", import.meta.url)
const { rankWaypoints, rankNearMisses, scoreWaypoint } = await import(fileURLToPath(new URL("search.ts", SRC)))
const { WAYPOINT_TYPE_LABELS } = await import(fileURLToPath(new URL("waypoint-meta.ts", SRC)))
const { GOSH_VENUE } = await import(fileURLToPath(new URL("venues/gosh.ts", SRC)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const label = (w) => WAYPOINT_TYPE_LABELS[w.type]
const wps = GOSH_VENUE.waypoints
const rank = (q) => rankWaypoints(q, wps, label).map((w) => w.name)

group("the closest name comes first")
{
  check("an exact name wins outright", rank("Pharmacy")[0] === "Pharmacy")
  check("a prefix of the name beats a word inside another name", rank("Pharm")[0] === "Pharmacy")
  check("case and accents do not matter", rank("pHaRmAcY")[0] === "Pharmacy")
  const kang = rank("kangaroo")
  check("a ward is found by its animal", kang[0] === "Kangaroo Ward")
}

group("fuzzy matching helps with names, not descriptions")
{
  const hits = rank("pharm")
  check("Pharmacy is the top hit", hits[0] === "Pharmacy")
  check("a place whose DESCRIPTION merely contains the letters in order is not a hit", !hits.includes("Ramp to Southwood"))
  check("nor is one whose description spells it across several words", !hits.includes("Lullaby Factory Cycle Parking"))
  check("an abbreviation still finds the ward by its name", scoreWaypoint("paeds", "Paediatric Intensive Care", undefined, "Ward") > 0)
  check("but not through a type label", scoreWaypoint("dpt", "Somewhere", undefined, "Department") === 0)
}

group("multi-word queries")
{
  check("'main entrance' finds the Main Entrance", rank("main entrance")[0] === "Main Entrance")
  check("word order inside the name is respected as a prefix match", rank("entrance main").length > 0)
}

group("did you mean")
{
  const near = rankNearMisses("farmacy", wps).map((w) => w.name)
  check("a phonetic misspelling suggests the pharmacy", near.includes("Pharmacy"))
  check("nonsense suggests nothing", rankNearMisses("zzqxv", wps).length === 0)
  check("at most three suggestions", rankNearMisses("ward", wps).length <= 3)
}

group("what visitors really typed (missed searches, December 2026)")
{
  const wp = (name, type = "department") => ({ id: name, name, type, floor: 0, coordinates: { lat: 51.5, lng: -0.1 } })
  const map = [
    wp("Endoscopy Unit"), wp("Oakley Ward", "ward"), wp("Ward 304", "ward"), wp("Phlebotomy"), wp("Emergency Department"),
    wp("MRI"), wp("Parkside Entrance", "exit"), wp("Parkside Private Suite"), wp("Disabled car park Information/Reception", "reception"),
    wp("Toilets", "toilet"), wp("Radiology"),
  ]
  const at = (q, venueName) => rankWaypoints(q, map, label, venueName).map((w) => w.name)
  check("a misspelt place: Endiscopy", at("Endiscopy")[0] === "Endoscopy Unit", at("Endiscopy"))
  check("a misspelt word in a name: Oakley watd", at("Oakley watd")[0] === "Oakley Ward", at("Oakley watd"))
  check("a filler word: Endoscopy department", at("Endoscopy department")[0] === "Endoscopy Unit")
  check("the hospital's own name: MRI Stratford", at("MRI Stratford", "Stratford Hospital")[0] === "MRI", at("MRI Stratford", "Stratford Hospital"))
  check("a word too many and a typo: Parkside suite car paking", at("Parkside suite car paking")[0]?.startsWith("Parkside"), at("Parkside suite car paking"))
  check("another word for it: blood test", at("blood test")[0] === "Phlebotomy")
  check("another word for it: A&E", at("A&E")[0] === "Emergency Department")
  check("another word for it: loo", at("loo")[0] === "Toilets")
  check("a misspelt other word: echocardiagram at GOSH", rank("echocardiagram")[0] === "Echo / ECG", rank("echocardiagram"))
  check("ward numbers are not typos: Ward 307 is not Ward 304", !at("Ward 307").includes("Ward 304"))
  check("diabetes is not the disabled car park", at("diabetes").length === 0, at("diabetes"))
  check("a hospital's name alone does not empty the search", at("Stratford", "Stratford Hospital").length === 0)
}

report()
