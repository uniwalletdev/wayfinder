// The UK's hospitals that the app's NHS register does not already list.
//
// The app's UK directory is the NHS register (ODS trust sites, England, with
// Wales where trusts file sites there; src/lib/venues/nhs-hospitals-data.ts)
// plus the hand-built mapped venues. Everything else is missing from it:
// private and independent hospitals (Spire, Nuffield Health, Circle, HCA UK,
// Ramsay…) and the hospitals of NHS Scotland and Northern Ireland's HSC, which
// are not in the English register. OpenStreetMap has them all.
//
// This takes the UK list scripts/world/fetch-hospitals.mjs wrote from
// OpenStreetMap (data/world/hospitals/GB.json, fetched with --skip none) and
// drops the ones that are an NHS register site or a mapped venue already in the
// app: within SAME_M of one, or within NEAR_M and sharing a word of its name
// ("Wythenshawe"). A private hospital on its own plot next door ("Spire
// Manchester" beside Manchester Royal Infirmary) shares no such word and stays. The
// full OpenStreetMap list is kept as GB.all.json, so running this twice does
// not filter a filtered list.
//
// Run: node scripts/world/fetch-hospitals.mjs --countries GB --skip none
//      node scripts/world/uk-non-nhs.mjs
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "fs"
import { readMappedVenues } from "../nhs/lib/mapped.mjs"

const LIST = "data/world/hospitals/GB.json"
const ALL = "data/world/hospitals/GB.all.json"
const NHS = "src/lib/venues/nhs-hospitals-data.ts"
const SAME_M = 80
const NEAR_M = 400
const GENERIC = new Set(["hospital", "hospitals", "general", "royal", "infirmary", "community", "district", "university", "memorial",
  "county", "centre", "center", "medical", "health", "healthcare", "nhs", "trust", "foundation", "the", "and", "for", "saint", "clinic",
  "unit", "wing", "site", "campus", "city", "north", "south", "east", "west", "new", "old", "private", "national"])
// Independent providers: a hospital of theirs is its own place even when it
// shares a town name with the NHS hospital next door ("Spire Manchester").
const PRIVATE = /\b(spire|nuffield|circle|bmi|hca|ramsay|benenden|practice plus|priory|cygnet|schoen|one healthcare|aspen|kims|horder|london clinic|cromwell|wellington|bupa|princess grace|harley street|portland|lister|syon|chelsea westminster private|private)\b/i
const words = (s) => new Set(String(s).toLowerCase().replace(/['’]s?\b/g, "").split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !GENERIC.has(w)))

if (!existsSync(LIST) && !existsSync(ALL)) {
  console.error(`${LIST} not found. Run first: node scripts/world/fetch-hospitals.mjs --countries GB --skip none`)
  process.exit(1)
}
// A fresh fetch overwrites GB.json with the full list: keep that as GB.all.json.
const listDoc = existsSync(LIST) ? JSON.parse(readFileSync(LIST, "utf8")) : null
if (listDoc && !listDoc.nonNhsOnly) copyFileSync(LIST, ALL)
const all = JSON.parse(readFileSync(ALL, "utf8"))

const known = []
for (const m of readFileSync(NHS, "utf8").matchAll(/\[\s*"((?:[^"\\]|\\.)*)",\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),/g)) {
  known.push({ name: m[1], lat: Number(m[2]), lng: Number(m[3]) })
}
const nhsCount = known.length
for (const v of readMappedVenues()) known.push({ name: v.name, lat: v.lat, lng: v.lng })
if (nhsCount < 1000) {
  console.error(`Only ${nhsCount} NHS sites read from ${NHS}: the file's format has changed; not filtering.`)
  process.exit(1)
}

const metres = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180))
const kept = []
let dropped = 0
for (const h of all.hospitals ?? []) {
  const mine = words(h.name)
  const near = known.some((k) => {
    if (Math.abs(k.lat - h.lat) > 0.01) return false
    const d = metres(k, h)
    if (d <= SAME_M) return true
    if (PRIVATE.test(`${h.name} ${h.operator ?? ""}`)) return false
    return d <= NEAR_M && [...words(k.name)].some((w) => mine.has(w))
  })
  if (near) dropped++
  else kept.push(h)
}
writeFileSync(LIST, JSON.stringify({ ...all, nonNhsOnly: true, count: kept.length, hospitals: kept }) + "\n")
const withSite = kept.filter((h) => h.website).length
console.log(`UK hospitals in OpenStreetMap: ${(all.hospitals ?? []).length}`)
console.log(`  already in the app (one of ${nhsCount} NHS register sites or a mapped venue): ${dropped}`)
console.log(`  not in the app (private, independent, NHS Scotland, Northern Ireland…): ${kept.length}, ${withSite} with a website`)
console.log(`Written: ${LIST} (the full list stays in ${ALL})`)
