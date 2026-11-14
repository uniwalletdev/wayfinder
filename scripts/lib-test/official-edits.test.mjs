// Checks hospitals' edits to their Official maps (src/lib/official-edits.ts):
// how they are laid over the map a hospital ships with, what is accepted from
// the app, and that only a manager may make them.
//
// Run: node scripts/lib-test/official-edits.test.mjs
import { register } from "node:module"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const E = await import(new URL("../../src/lib/official-edits.ts", import.meta.url).href)
const O = await import(new URL("../../src/lib/billing/org-roles.ts", import.meta.url).href)
const { group, check, report } = await import("../nhs/test/harness.mjs")

const at = (lat, lng) => ({ lat, lng })
const venue = {
  id: "gosh",
  slug: "gosh",
  name: "GOSH",
  category: "hospital",
  center: at(51.5, -0.12),
  defaultZoom: 18,
  visibility: "public",
  verified: true,
  floorPlans: [
    { id: "p0", floor: 0, label: "Ground", imageUrl: "/a.png", bounds: [[51.4, -0.2], [51.6, -0.1]] },
    { id: "p1", floor: 1, label: "First", imageUrl: "/b.png", bounds: [[51.4, -0.2], [51.6, -0.1]] },
  ],
  waypoints: [
    { id: "w1", name: "Kangaroo Ward", type: "ward", coordinates: at(51.5, -0.12), floor: 1, description: "Level 1" },
    { id: "w2", name: "Old Pharmacy", type: "pharmacy", coordinates: at(51.5, -0.121), floor: 0 },
    { id: "w3", name: "Main Entrance", type: "exit", coordinates: at(51.5, -0.122), floor: 0 },
  ],
  trails: [{ id: "t0", floor: 0, points: [at(51.5, -0.12), at(51.5, -0.121)] }],
  quickAccess: ["Main Entrance", "Old Pharmacy", "Kangaroo Ward"],
}
const place = (o) => ({ id: "x", baseId: null, hidden: false, name: "N", type: "other", coordinates: at(51.5, -0.12), floor: 0, description: null, ...o })

group("laying edits over the shipped map")
{
  const edits = {
    venueId: "gosh",
    places: [
      place({ id: "e1", baseId: "w1", name: "Kangaroo Ward (Koala Wing)", type: "ward", coordinates: at(51.501, -0.12), floor: 2 }),
      place({ id: "e2", baseId: "w2", hidden: true, name: "Old Pharmacy", type: "pharmacy" }),
      place({ id: "e3", name: "New Café", type: "canteen", floor: 0 }),
    ],
    plans: [{ id: "np", floor: 1, label: "First (2026)", imageUrl: "/api/official/plans/np", bounds: [[51.4, -0.2], [51.6, -0.1]] }],
    trails: [{ id: "nt", floor: 1, points: [at(51.5, -0.12), at(51.501, -0.12)] }],
    updatedAt: "2026-11-02",
  }
  const v = E.applyOfficialEdits(venue, edits)
  const names = v.waypoints.map((w) => w.name)
  check("a renamed place shows its new name, in its old place in the list", names[0] === "Kangaroo Ward (Koala Wing)")
  check("and keeps its id, so links to it still work", v.waypoints[0].id === "w1")
  check("a moved place is where it was moved, on its new floor", v.waypoints[0].coordinates.lat === 51.501 && v.waypoints[0].floor === 2)
  check("a change without details keeps the shipped ones", E.applyOfficialEdits(venue, { ...edits, places: [place({ baseId: "w1", name: "K" })] }).waypoints[0].description === "Level 1")
  check("a place taken off is gone", !names.includes("Old Pharmacy"))
  check("a new place is added after the shipped ones", names[names.length - 1] === "New Café" && v.waypoints.length === 3)
  check("an untouched place stays as shipped", v.waypoints.some((w) => w.id === "w3" && w.name === "Main Entrance"))
  check("an uploaded plan replaces the shipped plan for its floor", v.floorPlans.find((p) => p.floor === 1)?.id === "np" && v.floorPlans.length === 2)
  check("other floors keep their plans", v.floorPlans.find((p) => p.floor === 0)?.id === "p0")
  check("a renamed place keeps its quick-access shortcut; one taken off loses it", JSON.stringify(v.quickAccess) === '["Main Entrance","Kangaroo Ward (Koala Wing)"]')
  check("walked routes join the corridors", v.trails.length === 2 && v.trails[1].id === "nt")
  check("the shipped venue is not changed", venue.waypoints[0].name === "Kangaroo Ward" && venue.floorPlans[1].id === "p1")
  check("another hospital's edits do nothing", E.applyOfficialEdits(venue, { ...edits, venueId: "other" }) === venue)
  check("no edits, the same venue", E.applyOfficialEdits(venue, E.EMPTY_EDITS("gosh")) === venue && E.applyOfficialEdits(venue, null) === venue)
}

group("what the app may send")
{
  const ok = E.parsePlace({ name: "  Koala   Ward ", type: "ward", coordinates: at(51.5, -0.1), floor: 2, description: "" })
  check("a place is tidied", ok?.name === "Koala Ward" && ok.description === null && ok.type === "ward")
  check("an unknown type becomes other", E.parsePlace({ name: "X", type: "spaceship", coordinates: at(0, 0), floor: 0 })?.type === "other")
  check("no name, no place", E.parsePlace({ name: " ", type: "ward", coordinates: at(0, 0), floor: 0 }) === null)
  check("coordinates must be on the map", E.parsePlace({ name: "X", type: "ward", coordinates: at(95, 0), floor: 0 }) === null)
  check("a floor is a whole number", E.parsePlace({ name: "X", type: "ward", coordinates: at(0, 0), floor: 1.5 }) === null)
  check("names are capped", E.parsePlace({ name: "x".repeat(500), type: "ward", coordinates: at(0, 0), floor: 0 })?.name.length === E.NAME_MAX)
  check("a change can be just a name", JSON.stringify(E.parsePlaceChange({ name: "Café" })) === '{"name":"Café"}')
  check("a move carries where and which floor", E.parsePlaceChange({ coordinates: at(51, 0), floor: 3 })?.floor === 3)
  check("an empty change is refused", E.parsePlaceChange({}) === null)
  check("a bad type in a change is refused", E.parsePlaceChange({ type: "spaceship" }) === null)
  check("details can be cleared", E.parsePlaceChange({ description: null })?.description === null)
  const merged = E.changedPlace({ name: "A", type: "ward", coordinates: at(1, 1), floor: 0, description: "d" }, { name: "B" })
  check("a change keeps what it does not touch", merged.name === "B" && merged.description === "d" && merged.floor === 0 && merged.hidden === false)
  check("a walked route needs two points or more", E.parseTrail({ floor: 0, points: [at(0, 0)] }) === null && E.parseTrail({ floor: 0, points: [at(0, 0), at(0, 1)] })?.points.length === 2)
  const img = `data:image/png;base64,${Buffer.alloc(3000).toString("base64")}`
  const plan = E.parsePlan({ floor: 1, label: "", image: img, bounds: [[51.4, -0.2], [51.6, -0.1]] })
  check("a plan is a placed PNG, JPEG or WebP", plan?.imageType === "image/png" && plan.label === "Floor 1")
  check("an SVG plan is refused", E.parsePlan({ floor: 1, image: `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`, bounds: [[51.4, -0.2], [51.6, -0.1]] }) === null)
  check("a plan with no area is refused", E.parsePlan({ floor: 1, image: img, bounds: [[51.4, -0.2], [51.4, -0.1]] }) === null)
  check("a plan over 5 MB is refused", E.parsePlan({ floor: 1, image: `data:image/png;base64,${Buffer.alloc(E.PLAN_MAX_BYTES + 10).toString("base64")}`, bounds: [[51.4, -0.2], [51.6, -0.1]] }) === null)
}

group("who may edit")
{
  check("a manager edits the map", O.canOrg("manager", "map.edit"))
  check("a viewer does not", !O.canOrg("viewer", "map.edit"))
  check("nobody without a role does", !O.canOrg(null, "map.edit"))
}


group("staff-only and closed areas")
{
  const sq = [at(51.5, -0.12), at(51.5, -0.1199), at(51.5001, -0.1199), at(51.5001, -0.12)]
  const ok = E.parseArea({ floor: 0, polygon: sq, kind: "staff", label: "  Theatres  corridor " })
  check("a square on one floor is accepted, its label tidied", ok?.kind === "staff" && ok.polygon.length === 4 && ok.label === "Theatres corridor")
  check("closed is a kind", E.parseArea({ floor: 0, polygon: sq, kind: "closed" })?.kind === "closed")
  check("an unknown kind is refused", E.parseArea({ floor: 0, polygon: sq, kind: "vip" }) === null)
  check("two points are not an area", E.parseArea({ floor: 0, polygon: sq.slice(0, 2), kind: "staff" }) === null)
  check("a flat line is not an area", E.parseArea({ floor: 0, polygon: [at(51.5, -0.12), at(51.5, -0.11), at(51.5, -0.1)], kind: "staff" }) === null)
  check("a slip across the city is refused", E.parseArea({ floor: 0, polygon: [at(51.5, -0.12), at(51.5, -0.05), at(51.55, -0.05)], kind: "staff" }) === null)
  check("a bad corner is refused", E.parseArea({ floor: 0, polygon: [...sq.slice(0, 3), { lat: "x", lng: 1 }], kind: "staff" }) === null)
  check("too many corners are refused", E.parseArea({ floor: 0, polygon: Array.from({ length: E.MAX_AREA_POINTS + 1 }, (_, i) => at(51.5 + i * 1e-6, -0.12 + (i % 2) * 1e-5)), kind: "staff" }) === null)

  const edits = { ...E.EMPTY_EDITS("gosh"), areas: [{ id: "a1", floor: 0, polygon: sq, kind: "closed", label: null }] }
  check("an area alone counts as an edit", E.hasEdits(edits))
  const v = E.applyOfficialEdits({ ...venue, restrictedAreas: [{ id: "m1", floor: 1, polygon: sq, kind: "staff", source: "map" }] }, edits)
  check("it joins the map's own areas", v.restrictedAreas?.length === 2 && v.restrictedAreas[1].id === "a1" && v.restrictedAreas[1].source === "official")
  check("with no label, none is set", !("label" in v.restrictedAreas[1]))
  const old = { venueId: "gosh", places: [], plans: [], trails: [{ id: "t", floor: 0, points: [at(51.5, -0.12), at(51.5, -0.121)] }], updatedAt: null }
  check("edits cached before areas existed still apply", E.applyOfficialEdits(venue, old).trails?.length === 2 && E.applyOfficialEdits(venue, old).restrictedAreas === undefined)
}

report()
