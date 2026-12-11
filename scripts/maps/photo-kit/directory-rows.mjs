#!/usr/bin/env node
// Which rows of the NHS directory (src/lib/venues/nhs-hospitals-data.ts) a map
// covers, by the rule the data pipeline uses (scripts/nhs/build-sites.mjs:
// within 600 m sharing half the words of its name, or within 120 m sharing
// one), with the ids the app gives them now (src/lib/venues/nhs-hospitals.ts).
// A map built by hand takes those rows over at once rather than at the next
// data refresh, so its hospital is not on the map twice
// (.claude/skills/map-photo/SKILL.md).
//
//   node scripts/maps/photo-kit/directory-rows.mjs <venue id>
//       lists the rows the map covers, and the other rows within 600 m
//   node scripts/maps/photo-kit/directory-rows.mjs <venue id> --apply [--only ODS1,ODS2]
//       takes the covered rows (or just those codes) out of the directory and
//       points their ids at the map in src/lib/venues/directory-moved.json
//
// The venue must already be a module in src/lib/venues with its id, slug,
// name and center (scripts/maps/curated-sheet.mjs writes one).
import { readFileSync, writeFileSync } from "node:fs"
import { readMappedVenues } from "../../nhs/lib/mapped.mjs"
import { nameTokens, tokenOverlap } from "../../nhs/lib/match.mjs"
import { metresBetween } from "../../nhs/lib/sites.mjs"
import { directoryIds, readMoved, writeMoved } from "../../nhs/lib/directory-ids.mjs"
import { dataPath, readJson, repoPath } from "../../nhs/lib/paths.mjs"

const NEAR_M = 600
const SAME_BUILDING_M = 120

const args = process.argv.slice(2)
const apply = args.includes("--apply")
const onlyAt = args.indexOf("--only")
const only = onlyAt >= 0 ? new Set((args[onlyAt + 1] ?? "").split(",").filter(Boolean)) : null
const venueId = args.find((a, i) => !a.startsWith("--") && (onlyAt < 0 || i !== onlyAt + 1))
if (!venueId) {
  console.error("usage: directory-rows.mjs <venue id> [--apply [--only ODS1,ODS2]]")
  process.exit(1)
}

const venue = readMappedVenues().find((v) => v.id === venueId)
if (!venue) {
  console.error(`No venue module in src/lib/venues has id "${venueId}"`)
  process.exit(1)
}
const aliasDoc = readJson(dataPath("venue-aliases.json"), { aliases: {} })
const tokenSets = [venue.name, ...(aliasDoc.aliases?.[venue.slug] ?? [])].map((n) => nameTokens(n))
const notCovered = new Set(Object.keys(aliasDoc.notCovered ?? {}))

const DATA = repoPath("src", "lib", "venues", "nhs-hospitals-data.ts")
const source = readFileSync(DATA, "utf8")
const ROW = /^ {2}\["((?:[^"\\]|\\.)*)", ([\d.-]+), ([\d.-]+), "([A-Z0-9]*)", "([^"]*)"\],?\n/gm
const rows = [...source.matchAll(ROW)].map((m) => ({
  line: m[0],
  name: JSON.parse(`"${m[1]}"`),
  lat: Number(m[2]),
  lng: Number(m[3]),
  ods: m[4],
}))
const moved = readMoved()
const ids = directoryIds(rows, new Set(Object.keys(moved.ids)))

const covered = []
const near = []
rows.forEach((row, i) => {
  const m = metresBetween(row.lat, row.lng, venue.lat, venue.lng)
  if (m > NEAR_M) return
  const overlap = Math.max(...tokenSets.map((set) => tokenOverlap(nameTokens(row.name), set)))
  const hit = { ...row, id: ids[i], m: Math.round(m), overlap: Number(overlap.toFixed(2)) }
  const covers = (overlap >= 0.5 || (m <= SAME_BUILDING_M && overlap > 0)) && !notCovered.has(row.ods)
  ;(covers ? covered : near).push(hit)
})

const show = (r) => `  ${r.id}  ${r.ods}  "${r.name}"  ${r.m} m, overlap ${r.overlap}`
console.log(`${venue.name} (${venue.id}) at ${venue.lat}, ${venue.lng}`)
console.log(covered.length ? `Covered (the pipeline would take these over):\n${covered.map(show).join("\n")}` : "Covered: none")
if (near.length) console.log(`Within ${NEAR_M} m but not covered (another hospital, or a name the map should list as an alias):\n${near.map(show).join("\n")}`)

if (!apply) process.exit(0)
const take = only ? [...covered, ...near].filter((r) => only.has(r.ods)) : covered
if (only) for (const code of only) if (!take.some((r) => r.ods === code)) {
  console.error(`--only ${code}: no directory row with that code within ${NEAR_M} m`)
  process.exit(1)
}
if (!take.length) {
  console.log("Nothing to take over.")
  process.exit(0)
}
let out = source
for (const r of take) out = out.replace(r.line, "")
writeFileSync(DATA, out)
for (const r of take) moved.ids[r.id] = { venue: venue.id, ods: r.ods }
writeMoved(moved)
console.log(`Took ${take.length} row(s) out of nhs-hospitals-data.ts and pointed their ids at ${venue.id} in directory-moved.json.`)
