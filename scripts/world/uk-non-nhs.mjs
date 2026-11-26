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

// The website of the group a hospital belongs to, for hospitals OpenStreetMap
// records none for (three in four of them). Independent providers run all their
// hospitals from one site, and so do the NHS boards of Scotland, the health
// boards of Wales and the HSC trusts of Northern Ireland; discover-plans crawls
// that site once and gives each map to the hospital it names.
const GROUP_SITES = [
  [/\bspire\b/i, "https://www.spirehealthcare.com"],
  [/\bnuffield\b/i, "https://www.nuffieldhealth.com"],
  [/\b(circle|bmi)\b/i, "https://www.circlehealthgroup.co.uk"],
  [/\bhca\b/i, "https://www.hcahealthcare.co.uk"],
  [/\bramsay\b/i, "https://www.ramsayhealth.co.uk"],
  [/\bpractice plus\b/i, "https://practiceplusgroup.com"],
  [/\bpriory\b/i, "https://www.priorygroup.com"],
  [/\bcygnet\b/i, "https://www.cygnethealth.co.uk"],
  [/\bbenenden\b/i, "https://www.benendenhospital.org.uk"],
  [/\bone healthcare\b/i, "https://www.onehealthcare.co.uk"],
  [/\baspen\b/i, "https://www.aspen-healthcare.co.uk"],
  [/\bkims\b/i, "https://www.kims.org.uk"],
  [/\blondon clinic\b/i, "https://www.thelondonclinic.co.uk"],
  [/\bcromwell hospital\b/i, "https://www.cromwellhospital.com"],
  // NHS Scotland boards
  [/\blothian\b/i, "https://services.nhslothian.scot"],
  [/\b(greater glasgow|ggc)\b/i, "https://www.nhsggc.scot"],
  [/\bgrampian\b/i, "https://www.nhsgrampian.org"],
  [/\btayside\b/i, "https://www.nhstayside.scot.nhs.uk"],
  [/\bnhs highland\b/i, "https://www.nhshighland.scot.nhs.uk"],
  [/\bnhs fife\b/i, "https://www.nhsfife.org"],
  [/\blanarkshire\b/i, "https://www.nhslanarkshire.scot.nhs.uk"],
  [/\bayrshire\b/i, "https://www.nhsaaa.net"],
  [/\bforth valley\b/i, "https://nhsforthvalley.com"],
  [/\bnhs borders\b/i, "https://www.nhsborders.scot.nhs.uk"],
  [/\bdumfries\b/i, "https://www.nhsdg.co.uk"],
  // Northern Ireland HSC trusts
  [/\bbelfast (health|hsc|trust)/i, "https://belfasttrust.hscni.net"],
  [/\bsouth eastern (health|hsc|trust)/i, "https://setrust.hscni.net"],
  [/\bnorthern (health|hsc|trust)/i, "https://www.northerntrust.hscni.net"],
  [/\bsouthern (health|hsc|trust)/i, "https://southerntrust.hscni.net"],
  [/\bwestern (health|hsc|trust)/i, "https://westerntrust.hscni.net"],
  // Welsh health boards
  [/\bcardiff and vale\b/i, "https://cavuhb.nhs.wales"],
  [/\bswansea bay\b/i, "https://sbuhb.nhs.wales"],
  [/\bbetsi cadwaladr\b/i, "https://bcuhb.nhs.wales"],
  [/\baneurin bevan\b/i, "https://abuhb.nhs.wales"],
  [/\bcwm taf\b/i, "https://ctmuhb.nhs.wales"],
  [/\bhywel dda\b/i, "https://hduhb.nhs.wales"],
  [/\bpowys teaching\b/i, "https://pthb.nhs.wales"],
]
function groupSite(h) {
  const text = `${h.name} ${h.operator ?? ""}`
  return GROUP_SITES.find(([re]) => re.test(text))?.[1] ?? null
}

// OpenStreetMap tags plenty of places amenity=hospital that are not one: GP
// surgeries, care homes, health centres, and a ward or department mapped as
// its own "hospital" ("Accident & Emergency"). The app lists hospitals.
const NOT_A_HOSPITAL = new RegExp(
  [
    "\\bsurgery\\b", "\\bnursing home\\b", "\\bcare home\\b", "\\bcare centre\\b", "\\bresidential\\b", "\\bmedical (practice|centre|center)\\b",
    "\\bhealth (centre|center|clinic)\\b", "\\bcentre for health\\b", "\\bgp\\b", "\\bdental\\b", "\\bdentist\\b", "\\bpharmacy\\b", "\\bopticians?\\b",
    "\\bambulance station\\b", "\\bfire station\\b", "\\bpolice\\b", "\\bvets?\\b", "\\bveterinary\\b", "\\bclose\\b", "\\bgrange\\b", "\\bhouse\\b$", "\\blodge\\b$", "\\bcourt\\b",
    "^(accident (and|&) emergency|a ?& ?e|emergency department|maternity( unit)?|outpatients?( department)?|minor injuries( unit)?|urgent (care|treatment) centre|x-?ray|radiology|pathology|physiotherapy|day surgery( unit)?|ward \\w+)$",
  ].join("|"),
  "i"
)
let notHospital = 0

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
  if (near) { dropped++; continue }
  // A name that says hospital or infirmary is one ("Aboyne Hospital and Health Centre").
  if (!/\b(hospital|infirmary|hospice)\b/i.test(h.name) && NOT_A_HOSPITAL.test(h.name.trim())) { notHospital++; continue }
  if (!h.website) {
    const site = groupSite(h)
    if (site) { h.website = site; h.websiteFrom = "group" }
  }
  kept.push(h)
}
writeFileSync(LIST, JSON.stringify({ ...all, nonNhsOnly: true, count: kept.length, hospitals: kept }) + "\n")
const withSite = kept.filter((h) => h.website).length
const fromGroup = kept.filter((h) => h.websiteFrom === "group").length
console.log(`UK hospitals in OpenStreetMap: ${(all.hospitals ?? []).length}`)
console.log(`  already in the app (one of ${nhsCount} NHS register sites or a mapped venue): ${dropped}`)
console.log(`  not a hospital (GP surgeries, care homes, health centres, departments mapped as hospitals): ${notHospital}`)
console.log(`  not in the app (private, independent, NHS Scotland, Northern Ireland…): ${kept.length}, ${withSite} with a website (${fromGroup} of them their group's)`)
console.log(`Written: ${LIST} (the full list stays in ${ALL})`)
