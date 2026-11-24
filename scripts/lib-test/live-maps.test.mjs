// Checks how the apps keep Findway's own maps current
// (src/lib/live-maps.ts): the pure comparisons first, then the real
// catalog (src/lib/venues/catalog.ts) running as the apps run it, against a
// pretend website.
//
// Run: node scripts/lib-test/live-maps.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

// As inside the apps: set before the modules read them.
const SITE = "https://findway.test"
process.env.NEXT_PUBLIC_APP_SHELL = "1"
process.env.NEXT_PUBLIC_API_BASE = SITE

const SRC = new URL("../../src/lib/venues/", import.meta.url)
const L = await import(fileURLToPath(new URL("../live-maps.ts", SRC)))
const { MAPPED_VENUE_SUMMARIES, VENUE_LOADERS } = await import(fileURLToPath(new URL("catalog-data.ts", SRC)))
const C = await import(fileURLToPath(new URL("catalog.ts", SRC)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const json = (o) => JSON.stringify(o)
const summary = (id, extra = {}) => ({ id, slug: id, name: `${id} Hospital`, center: { lat: 51.5, lng: -0.1 }, ...extra })
const venue = (id, extra = {}) => ({
  ...summary(id),
  subtitle: "",
  category: "hospital",
  defaultZoom: 17,
  visibility: "public",
  verified: false,
  floorPlans: [{ id: "g", floor: 0, label: "Ground", imageUrl: `/floorplans/${id}/ground.svg`, bounds: [[51.5, -0.11], [51.51, -0.1]] }],
  waypoints: [{ id: "w1", name: "Reception", floor: 0, coordinates: { lat: 51.505, lng: -0.105 } }],
  ...extra,
})

group("reading a manifest")
{
  const m = L.parseMapsManifest({ version: 1, venues: [summary("a", { rev: "r1" }), { id: "b", name: "No rev", center: { lat: 1, lng: 2 } }, summary("c", { rev: "r3", center: { lat: "x", lng: 1 } }), null] })
  check("maps with a fingerprint and a position are kept, anything else left out", json(m?.map((v) => v.id)) === json(["a"]))
  check("not a manifest: null", L.parseMapsManifest(null) === null && L.parseMapsManifest({ error: "nope" }) === null && L.parseMapsManifest("<html>") === null)
  check("an empty list says nothing: null", L.parseMapsManifest({ venues: [] }) === null)
}

group("which copy of a map to open")
{
  const live = new Map([["same", summary("same", { rev: "r1" })], ["changed", summary("changed", { rev: "r2" })], ["new", summary("new", { rev: "r9" })]])
  const bundled = new Map([["same", "r1"], ["changed", "r1"], ["gone", "r1"]])
  check("the same fingerprint: the app's own", L.liveRevToFetch("same", live, bundled) === null)
  check("a different one: the website's, by its fingerprint", L.liveRevToFetch("changed", live, bundled) === "r2")
  check("a map the app does not carry: the website's", L.liveRevToFetch("new", live, bundled) === "r9")
  check("a map the website no longer lists: the app's own", L.liveRevToFetch("gone", live, bundled) === null)
  check("no word from the website: the app's own", L.liveRevToFetch("changed", null, bundled) === null)
}

group("checking a map from the website")
{
  check("a whole map is accepted", L.isVenueFor(venue("x"), "x"))
  check("a different map than the one asked for is not", !L.isVenueFor(venue("y"), "x"))
  check("no places list is not a map", !L.isVenueFor({ ...venue("x"), waypoints: undefined }, "x"))
  check("a place with no position is not", !L.isVenueFor(venue("x", { waypoints: [{ id: "w", floor: 0 }] }), "x"))
  check("a plan with no image is not", !L.isVenueFor(venue("x", { floorPlans: [{ id: "g", floor: 0, bounds: [[0, 0], [1, 1]] }] }), "x"))
  check("an error page is not", !L.isVenueFor({ error: "No such map" }, "x") && !L.isVenueFor(null, "x"))
}

group("the list of maps in the app")
{
  const own = [summary("same", { preview: "/venue-previews/same.webp" }), summary("changed", { preview: "/venue-previews/changed.webp" }), summary("gone")]
  const revs = new Map([["same", "r1"], ["changed", "r1"], ["gone", "r1"]])
  const theirs = [summary("new", { rev: "r9", preview: "/venue-previews/new.webp" }), summary("same", { rev: "r1", preview: "/venue-previews/same.webp" }), summary("changed", { rev: "r2", name: "Changed Hospital (new name)", preview: "/venue-previews/changed.webp" })]
  const abs = (p) => `${SITE}${p}`
  check("no word from the website: the app's own list", L.shippedSummaries(own, null, revs, abs) === own)
  const list = L.shippedSummaries(own, theirs, revs, abs)
  check("the website's maps, in its order", json(list.map((v) => v.id)) === json(["new", "same", "changed"]))
  check("a map that is the same is the app's own summary, thumbnail from the app", list[1] === own[0] && list[1].preview === "/venue-previews/same.webp")
  check("a changed map is the website's, thumbnail from the website", list[2].name === "Changed Hospital (new name)" && list[2].preview === `${SITE}/venue-previews/changed.webp`)
  check("a new map is listed, thumbnail from the website", list[0].preview === `${SITE}/venue-previews/new.webp`)
  check("fingerprints are not part of a summary", list.every((v) => !("rev" in v)))
}

// The real catalog as the apps run it. The website has improved Newham's map
// and the Royal London's, and added a hospital; the Royal London's map cannot
// be fetched just now.
const NEWHAM = "newham-university-hospital"
const RLH = "royal-london"
const NEW = "new-hospital"
const own = { version: 1, venues: MAPPED_VENUE_SUMMARIES.map((v) => ({ ...v, rev: `r-${v.id}` })) }
const theirs = {
  version: 1,
  venues: [
    ...own.venues.map((v) => (v.id === NEWHAM || v.id === RLH ? { ...v, rev: `${v.rev}-2` } : v)),
    summary(NEW, { rev: "r-new", country: "GB", mapped: true, preview: "/venue-previews/new.webp" }),
  ],
}
let online = false
let failNew = true
const asked = []
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
globalThis.fetch = async (url) => {
  url = String(url)
  asked.push(url)
  if (url === "/maps-manifest.json") return reply(own)
  if (!online) throw new TypeError("fetch failed")
  if (url === `${SITE}/maps-manifest.json`) return reply(theirs)
  if (url === `${SITE}/api/maps/${NEWHAM}?rev=r-${NEWHAM}-2`) return reply({ ...(await VENUE_LOADERS[NEWHAM]()), name: "Newham Hospital (redrawn)" })
  if (url === `${SITE}/api/maps/${NEW}?rev=r-new`) return failNew ? reply({ error: "busy" }, 500) : reply(venue(NEW))
  if (url.startsWith(`${SITE}/api/maps/`)) return reply({ error: "busy" }, 500)
  throw new Error(`unexpected fetch ${url}`)
}

group("in the app, offline")
{
  const v = await C.loadVenue(NEWHAM)
  check("a map opens from the app's own copy", v?.name !== "Newham Hospital (redrawn)" && v?.floorPlans.every((p) => p.imageUrl.startsWith("/floorplans/")))
  const list = await C.loadCatalog("GB")
  check("the list is the app's own", !list.some((s) => s.id === NEW) && list.find((s) => s.id === "st-georges") === MAPPED_VENUE_SUMMARIES.find((s) => s.id === "st-georges"))
}

group("in the app, online")
{
  online = true
  // A minute later the website is asked again; until then, the app's own.
  const now = Date.now
  Date.now = () => now() + 61_000
  const plain = await C.loadVenue("st-georges")
  check("an unchanged map opens from the app, without asking for it", !asked.some((u) => u.includes("/api/maps/st-georges")) && plain?.floorPlans.every((p) => p.imageUrl.startsWith("/floorplans/")))
  const redrawn = await C.loadVenue("queens-hospital-romford")
  check("(and keeps doing so)", !!redrawn && !asked.some((u) => u.includes("/api/maps/queens")))
  const newham = await C.loadVenue(NEWHAM)
  check("a map opened offline is checked again: the website's improved copy, its plans from the website",
    newham?.name === "Newham Hospital (redrawn)" && newham.floorPlans.length > 0 && newham.floorPlans.every((p) => p.imageUrl.startsWith(`${SITE}/floorplans/`)))
  check("and kept: opened again, it is not fetched again", (await C.loadVenue(NEWHAM)) === newham && asked.filter((u) => u.includes(`/api/maps/${NEWHAM}`)).length === 1)
  const list = await C.loadCatalog("GB")
  check("the list read offline is read again: the new map is in it", list.some((s) => s.id === NEW && s.preview === `${SITE}/venue-previews/new.webp`))
  check("unchanged maps keep the app's own summaries", list.find((s) => s.id === "st-georges") === MAPPED_VENUE_SUMMARIES.find((s) => s.id === "st-georges"))
  const rlh = await C.loadVenue(RLH)
  check("an improved map the website cannot send just now opens from the app", asked.includes(`${SITE}/api/maps/${RLH}?rev=r-${RLH}-2`) && rlh?.id === RLH && rlh.floorPlans.every((p) => p.imageUrl.startsWith("/floorplans/")))
  await C.loadVenue(NEW).then(
    () => check("a new map the website cannot send just now fails, to be tried again", false),
    () => check("a new map the website cannot send just now fails, to be tried again", true),
  )
  failNew = false
  const fresh = await C.loadVenue(NEW)
  check("tried again, the new map opens, its plans from the website", fresh?.id === NEW && fresh.floorPlans[0].imageUrl === `${SITE}/floorplans/${NEW}/ground.svg`)
  check("an id that is no map at all is still nothing", (await C.loadVenue("venue-someones-own")) === null)
  check("a new map's country is known once the list is in", C.countryOfVenueId(NEW) === "GB" && C.isSeedVenueId(NEW))
  Date.now = now
}

report()
