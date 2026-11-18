// Checks the rating of indoor maps from OpenStreetMap
// (src/lib/world-quality.ts): what makes one good, usable or thin, which ones
// get a page search engines may index, how those pages are addressed, and that
// a page shows the hospital's own address.
//
// Run: node scripts/lib-test/world-quality.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const Q = await import(fileURLToPath(new URL("../../src/lib/world-quality.ts", import.meta.url)))
const H = await import(fileURLToPath(new URL("../../src/lib/hospital-pages.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const LAT0 = 48.2, LNG0 = 16.35
const at = (x, y) => ({ lat: LAT0 + y / 111320, lng: LNG0 + x / (111320 * Math.cos((LAT0 * Math.PI) / 180)) })
const places = (names) => names.map((name) => ({ name }))
const corridor = (m) => [{ id: "c", floor: 0, points: [at(0, 0), at(m, 0)] }]

group("what a map holds")
{
  const s = Q.indoorStats({ waypoints: places(["Toilets", "Toilets", "Lift", "Radiology", ""]), floorPlans: [{}, {}], trails: corridor(120) })
  check("places, and different names: ten toilets are one", s.places === 5 && s.named === 3, JSON.stringify(s))
  check("floors", s.floors === 2)
  check("corridor length in metres", Math.abs(s.corridorM - 120) <= 1, s.corridorM)
  check("an empty map is all zeros", JSON.stringify(Q.indoorStats({})) === JSON.stringify({ places: 0, named: 0, floors: 0, corridorM: 0 }))
}

group("good, usable or thin")
{
  const names = (n) => places(Array.from({ length: n }, (_, i) => `Room ${i}`))
  const rate = (n, m, floors = 1) => Q.indoorTier(Q.indoorStats({ waypoints: names(n), floorPlans: Array.from({ length: floors }), trails: corridor(m) }))
  check("a whole hospital is good", rate(25, 400) === "good")
  check("many places but no corridors is not good", rate(25, 10) === "thin")
  check("a few clinics with a corridor are usable", rate(10, 60) === "usable")
  check("a handful of rooms is thin", rate(5, 200) === "thin")
  check("only thin maps are kept out of search indexes", !Q.isIndexable("thin") && Q.isIndexable("usable") && Q.isIndexable("good"))
  const big = Q.indoorScore({ places: 40, named: 30, floors: 4, corridorM: 900 })
  const small = Q.indoorScore({ places: 8, named: 8, floors: 1, corridorM: 50 })
  check("a richer map scores higher", big > small, `${big} vs ${small}`)
}

group("page addresses")
{
  const rows = [
    { id: "osm-at-r2", name: "Klinik Ottakring", city: "Wien", country: "AT" },
    { id: "osm-de-w5", name: "St. Josef Hospital", city: "Bochum", country: "DE" },
    { id: "osm-de-w9", name: "St. Josef Hospital", city: "Essen", country: "DE" },
    { id: "osm-gb-w1", name: "Great Ormond Street Hospital", city: "London", country: "GB" },
  ]
  const taken = new Set(["great-ormond-street-hospital"])
  const slugs = Q.worldSlugs(rows, taken)
  check("a unique name is its address", slugs.get("osm-at-r2") === "klinik-ottakring")
  check("two of a name each add their town", slugs.get("osm-de-w5") === "st-josef-hospital-bochum" && slugs.get("osm-de-w9") === "st-josef-hospital-essen")
  check("a name Findway's own maps use adds its town", slugs.get("osm-gb-w1") === "great-ormond-street-hospital-london")
  check("the same maps always get the same addresses", JSON.stringify([...Q.worldSlugs([...rows].reverse(), taken)].sort()) === JSON.stringify([...slugs].sort()))
  const twins = Q.worldSlugs([{ id: "osm-de-w1", name: "Klinikum", city: "Ulm", country: "DE" }, { id: "osm-de-w2", name: "Klinikum", city: "Ulm", country: "DE" }], new Set())
  check("same name and town fall back to the id", new Set(twins.values()).size === 2 && [...twins.values()].some((s) => s.endsWith("osm-de-w2")))
}

group("the page shows the hospital's own address")
{
  const venue = { id: "osm-at-r2", slug: "x", name: "Klinik Ottakring", subtitle: "Wien · Indoor map from OpenStreetMap", category: "hospital", center: at(0, 0), defaultZoom: 18, floorPlans: [], waypoints: [], visibility: "public", verified: false, country: "AT" }
  const page = Q.pageVenue(venue, { street: "Montleartstraße 37", city: "Wien", postcode: "1160", operator: "Wiener Gesundheitsverbund" })
  const a = H.hospitalAddress(page)
  check("who runs it", a.trust === "Wiener Gesundheitsverbund")
  check("street, town and postcode as given", a.street === "Montleartstraße 37" && a.locality === "Wien" && a.postcode === "1160" && a.line === "Montleartstraße 37, Wien, 1160", JSON.stringify(a))
  const bare = H.hospitalAddress(Q.pageVenue(venue, { city: "Wien" }))
  check("with only a town, the town", bare.line === "Wien" && bare.trust === undefined && bare.street === undefined)
  check("the map's credit is never read as an address", !JSON.stringify(a).includes("Indoor map from OpenStreetMap"))
}

report()
