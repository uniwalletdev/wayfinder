// Checks the map's home sheet helpers: distances in the visitor's units,
// nearest hospitals, emergency numbers, the place line on a card
// (src/lib/explore.ts), and recent and saved places kept on the device
// (src/lib/places-memory.ts).
//
// Run: node scripts/lib-test/explore.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

// A browser's storage and events, enough for places-memory.
const store = new Map()
let events = 0
globalThis.window = {
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  },
  dispatchEvent: () => {
    events++
    return true
  },
}

const SRC = new URL("../../src/lib/", import.meta.url)
const E = await import(fileURLToPath(new URL("explore.ts", SRC)))
const P = await import(fileURLToPath(new URL("places-memory.ts", SRC)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

group("distances in the visitor's units")
{
  check("the UK and the US read miles", E.usesMiles("GB") && E.usesMiles("us") && !E.usesMiles("DE") && !E.usesMiles(null))
  check("short distances in miles keep a decimal", E.formatDistance(483, true) === "0.3 mi")
  check("a few metres is still 0.1 mi, never 0.0", E.formatDistance(20, true) === "0.1 mi")
  check("long distances in miles are whole", E.formatDistance(933_000, true) === "580 mi")
  check("under a kilometre is metres, to the nearest 10", E.formatDistance(347, false) === "350 m" && E.formatDistance(2, false) === "10 m")
  check("kilometres keep a decimal under 10", E.formatDistance(1234, false) === "1.2 km" && E.formatDistance(14_200, false) === "14 km")
  check("nonsense is blank", E.formatDistance(NaN, true) === "" && E.formatDistance(-1, false) === "")
}

group("nearest hospitals")
{
  const v = (id, lat, lng, extra = {}) => ({ id, slug: id, name: id, category: "hospital", center: { lat, lng }, defaultZoom: 17, visibility: "public", verified: false, mapped: false, ...extra })
  const here = { lat: 51.52, lng: -0.12 }
  const list = [
    v("far", 52.2, 0.14),
    v("near", 51.521, -0.121, { mapped: true }),
    v("mid", 51.5, -0.1, { emergency: true }),
    v("private", 51.52, -0.12, { visibility: "private" }),
    v("mall", 51.52, -0.12, { category: "mall" }),
    v("drawing", 51.52, -0.12, { illustrative: true }),
    v("near", 51.521, -0.121),
  ]
  const near = E.nearestHospitals(list, here)
  check("nearest first", near.map((n) => n.venue.id).join() === "near,mid,far")
  check("only public, real hospitals, each once", near.length === 3)
  check("distances are metres", near[0].distanceM > 0 && near[0].distanceM < 200)
  check("limit", E.nearestHospitals(list, here, { limit: 1 }).length === 1)
  check("emergency only", E.nearestHospitals(list, here, { emergencyOnly: true }).map((n) => n.venue.id).join() === "mid")
  check("inside maps only", E.nearestHospitals(list, here, { mappedOnly: true }).map((n) => n.venue.id).join() === "near")
  const twins = [
    v("rlhim-1", 51.521741, -0.121374, { name: "Royal London Hospital for Integrated Medicine" }),
    v("rlhim-2", 51.521741, -0.121374, { name: "The Royal London Hospital for Integrated Medicine" }),
    v("nhs-gosh", 51.5225, -0.1203, { name: "Great Ormond Street Hospital" }),
    v("gosh", 51.522557, -0.120219, { name: "Great Ormond Street Hospital", mapped: true }),
    v("nhnn", 51.5222, -0.1225, { name: "National Hospital for Neurology and Neurosurgery" }),
  ]
  const deduped = E.nearestHospitals(twins, here).map((n) => n.venue.id)
  check("a hospital listed under two names shows once", deduped.filter((id) => id.startsWith("rlhim")).length === 1)
  check("a mapped hospital wins over its directory twin", deduped.includes("gosh") && !deduped.includes("nhs-gosh"))
  check("neighbours with different names both show", deduped.includes("nhnn"))
  check("far apart, the same name is two hospitals", !E.sameHospital({ name: "St Mary's Hospital", center: { lat: 51.51, lng: -0.17 } }, { name: "St Mary's Hospital", center: { lat: 50.7, lng: -1.29 } }))
}

group("emergency numbers")
{
  check("the UK is 999", E.emergencyNumber("GB") === "999")
  check("the US is 911", E.emergencyNumber("us") === "911")
  check("elsewhere 112", E.emergencyNumber("DE") === "112" && E.emergencyNumber(undefined) === "112")
}

group("the place line on a card")
{
  check("a city wins", E.placeLine({ city: "Berlin", subtitle: "x" }) === "Berlin")
  check("a UK subtitle gives its town, without the postcode", E.placeLine({ subtitle: "Barts Health NHS Trust · Whitechapel Road, London E1 1BB" }) === "London")
  check("a town with no postcode", E.placeLine({ subtitle: "Trust · Hills Road, Cambridge" }) === "Cambridge")
  check("a bare directory subtitle says nothing", E.placeLine({ subtitle: "NHS Hospital" }) === "" && E.placeLine({ subtitle: "Hospital · Germany" }) === "")
  check("…or its postcode, when there is one", E.placeLine({ subtitle: "NHS Hospital", postcode: "SE18 4QH" }) === "SE18 4QH")
}

group("recent places")
{
  store.clear()
  P.addRecent({ venueId: "gosh", venueName: "GOSH", name: "GOSH" }, 1)
  P.addRecent({ venueId: "gosh", venueName: "GOSH", waypointId: "kangaroo", name: "Kangaroo Ward", subtitle: "Level 2" }, 2)
  P.addRecent({ venueId: "stg", venueName: "St George's", name: "St George's" }, 3)
  check("most recent first", P.loadRecents().map((r) => r.name).join() === "St George's,Kangaroo Ward,GOSH")
  P.addRecent({ venueId: "gosh", venueName: "GOSH", name: "GOSH" }, 4)
  check("opening again moves it to the top, once", P.loadRecents().map((r) => r.name).join() === "GOSH,St George's,Kangaroo Ward")
  for (let i = 0; i < 15; i++) P.addRecent({ venueId: `v${i}`, venueName: "V", name: `V${i}` }, 10 + i)
  check("at most ten are kept", P.loadRecents().length === 10 && P.loadRecents()[0].name === "V14")
  P.removeRecent("v14")
  check("one can be removed", P.loadRecents()[0].name === "V13")
  check("a change tells the sheet", events > 0)
  store.set(P.RECENTS_KEY, "not json")
  check("damaged storage reads as empty", P.loadRecents().length === 0)
  store.set(P.RECENTS_KEY, JSON.stringify([{ venueId: 1 }, { venueId: "a", venueName: "A", name: "A", at: 1 }]))
  check("malformed entries are skipped", P.loadRecents().length === 1)
}

group("saved places")
{
  store.clear()
  const kw = { venueId: "gosh", venueName: "GOSH", waypointId: "kangaroo", name: "Kangaroo Ward" }
  check("saving says it is saved", P.toggleSaved(kw, 1) === true && P.isSaved("gosh#kangaroo"))
  check("the hospital itself is a different place", !P.isSaved("gosh"))
  P.toggleSaved({ venueId: "gosh", venueName: "GOSH", name: "GOSH" }, 2)
  check("in the order saved", P.loadSaved().map((s) => s.name).join() === "Kangaroo Ward,GOSH")
  check("saving again removes it", P.toggleSaved(kw, 3) === false && !P.isSaved("gosh#kangaroo"))
  P.clearPlacesMemory()
  check("clearing removes both lists", P.loadSaved().length === 0 && P.loadRecents().length === 0)
}

report()
