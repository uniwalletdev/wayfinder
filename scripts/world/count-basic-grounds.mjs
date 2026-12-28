// How many hospitals could get a basic "getting there" site map: grounds
// fetched from OpenStreetMap, but no building on them named, so
// grounds-local.mjs builds nothing for them today ("no named buildings").
// A basic map would show what is there instead: the main and emergency
// entrances, car parks, the bus stop, a pharmacy.
//
// Only reads the files on this computer (data/world/hospitals/<CC>.json and
// data/world/campus-raw/<CC>.json). Publishes nothing, changes nothing.
//
// Run: node scripts/world/count-basic-grounds.mjs [--countries US,FR]
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { buildCampusVenue } from "./lib/campus.mjs"

const argv = process.argv.slice(2)
const only = argv.includes("--countries") ? argv[argv.indexOf("--countries") + 1].split(",").map((s) => s.trim().toUpperCase()) : null
const RAW = "data/world/campus-raw"
const LISTS = "data/world/hospitals"

const isMainDoor = (t) => t.entrance === "main" || t.entrance === "emergency" || t.emergency === "emergency_ward_entrance" || ((t.entrance && t.entrance !== "no") && t.name)
const isParking = (t) => t.amenity === "parking" || t.amenity === "parking_entrance" || t.building === "parking" || t.parking
const isTransport = (t) => t.highway === "bus_stop" || t.amenity === "bus_station" || t.amenity === "taxi" || t.railway === "station" || t.public_transport === "platform"
const isService = (t) => ["pharmacy", "cafe", "restaurant", "toilets", "atm", "reception_desk", "place_of_worship"].includes(t.amenity) || t.healthcare === "pharmacy" || t.aeroway === "helipad"

if (!existsSync(RAW)) {
  console.error(`${RAW} not found: run this in the wayfinder folder on the computer that fetched the grounds`)
  process.exit(1)
}
const codes = readdirSync(RAW).filter((f) => /^[A-Z]{2}\.json$/.test(f)).map((f) => f.slice(0, 2)).filter((c) => !only || only.includes(c)).sort()

const rows = []
for (const cc of codes) {
  if (!existsSync(`${LISTS}/${cc}.json`)) continue
  const list = JSON.parse(readFileSync(`${LISTS}/${cc}.json`, "utf8"))
  const raw = JSON.parse(readFileSync(`${RAW}/${cc}.json`, "utf8"))
  const byId = new Map(list.hospitals.map((h) => [h.id, h]))
  const r = { cc, unnamed: 0, good: 0, some: 0, nothing: 0 }
  for (const [rowId, elements] of Object.entries(raw.hospitals ?? {})) {
    const h = byId.get(rowId)
    if (!h) continue
    let b
    try {
      b = buildCampusVenue({ hospital: h, elements }, { id: "x", country: cc })
    } catch {
      continue
    }
    if (b.venue || b.reason !== "no named buildings") continue
    r.unnamed++
    let doors = 0, parking = 0, transport = 0, services = 0
    for (const el of elements) {
      const t = el.tags ?? {}
      if (isMainDoor(t)) doors++
      else if (isParking(t)) parking++
      else if (isTransport(t)) transport++
      else if (isService(t)) services++
    }
    const kinds = [doors, parking, transport, services].filter((n) => n > 0).length
    // Good: a main or emergency entrance and something else to find (parking,
    // transport, a service). Some: two useful things, but no main door.
    if (doors && kinds >= 2) r.good++
    else if (kinds >= 2 || doors + parking + transport + services >= 2) r.some++
    else r.nothing++
  }
  if (r.unnamed) rows.push(r)
}

rows.sort((a, b) => b.good - a.good || b.some - a.some)
const pad = (s, n) => String(s).padStart(n)
console.log(`\nHospitals with grounds but no named buildings, and what a basic map could show:\n`)
console.log(`country  no-names   good   some  too-little`)
for (const r of rows.slice(0, 40)) console.log(`${r.cc.padEnd(7)}${pad(r.unnamed, 9)}${pad(r.good, 7)}${pad(r.some, 7)}${pad(r.nothing, 12)}`)
if (rows.length > 40) console.log(`… and ${rows.length - 40} more countries`)
const t = rows.reduce((a, r) => ({ unnamed: a.unnamed + r.unnamed, good: a.good + r.good, some: a.some + r.some, nothing: a.nothing + r.nothing }), { unnamed: 0, good: 0, some: 0, nothing: 0 })
console.log(`\nAll ${rows.length} countries: ${t.unnamed} with no named buildings`)
console.log(`  good (main or emergency entrance plus parking, transport or a service): ${t.good}`)
console.log(`  some (two useful things, no main entrance):                            ${t.some}`)
console.log(`  too little for a map:                                                   ${t.nothing}`)
console.log(`\nNothing was published. Paste this back to decide.`)
