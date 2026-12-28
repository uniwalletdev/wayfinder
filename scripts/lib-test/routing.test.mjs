// Checks that a cross-floor route puts the walker back out at the SAME core it
// sent them into (src/lib/routing.ts, buildRoute).
//
// This runs against the real shipped function and the real GOSH venue data,
// because the bug it guards was invisible to any smaller fixture: it needed a
// venue whose lifts are named by BUILDING rather than by floor. GOSH has five
// separate lift cores all named "Lifts — <building>", and the matcher used to
// strip everything after the dash before comparing. All five collapsed to
// "Lifts", so whichever the array happened to list first won — and a walker who
// took the Octav Botnar Wing lift up from Level 2 was told to step out at the
// Nurses Home, 125 m away on the far side of the site, with the drawn route
// jumping straight across the hospital to get there.
//
// Run: node scripts/lib-test/routing.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const SRC = new URL("../../src/lib/", import.meta.url)
const { buildRoute, distanceMeters } = await import(fileURLToPath(new URL("routing.ts", SRC)))
const { GOSH_VENUE } = await import(fileURLToPath(new URL("venues/gosh.ts", SRC)))

const { group, check, report } = await import("../nhs/test/harness.mjs")

const wps = GOSH_VENUE.waypoints
const byId = (id) => {
  const w = wps.find((x) => x.id === id)
  if (!w) throw new Error(`fixture drifted: no waypoint "${id}" in the GOSH venue`)
  return w
}
// Closest approach of the drawn line to a given place — the honest measure of
// "did the route actually go past here".
const nearestApproach = (route, w) =>
  Math.min(...route.geometry.map((p) => distanceMeters(p, w.coordinates)))

const routeFrom = (start, dest) =>
  buildRoute(start.coordinates, start.floor, dest, wps, "walking", GOSH_VENUE.trails ?? [], "stepfree", GOSH_VENUE.floorNaming)

group("a cross-floor route exits at the core it entered")
{
  // Level 2 (index 0) → Level 5 (index 3), entirely inside the Octav Botnar Wing.
  const lift = byId("octavbotnar-lifts-l2")
  const dest = wps.find((w) => w.floor === 3 && /Octav Botnar/.test(w.description ?? "") && w.type !== "lift" && w.type !== "stairs")
  const route = routeFrom(lift, dest)

  const obwUpstairs = wps.find((w) => w.type === "lift" && w.floor === 3 && w.name === lift.name)
  const nursesUpstairs = wps.find((w) => w.type === "lift" && w.floor === 3 && /Nurses Home/.test(w.name))

  check("the route leaves from the Octav Botnar lift", nearestApproach(route, obwUpstairs) < 2)
  check("and never crosses the site to the Nurses Home", nearestApproach(route, nursesUpstairs) > 50)
  // The two cores are 125 m apart, so a route that swapped them could not come
  // in under this even before walking anywhere.
  check("so the whole journey stays short", route.totalDistance < 125)
}

group("buildings with two cores pick the nearer one")
{
  // Morgan Stanley has a north and a south lift lobby on every level, ~40 m
  // apart. Their names differ, so exact-name matching carries this — but the
  // distance tiebreak has to not undo it.
  const south = byId("morganstanley-south-lift-lobby-l2")
  const dest = wps.find((w) => w.floor === 3 && /Morgan Stanley/.test(w.description ?? "") && w.type !== "lift" && w.type !== "stairs")
  const route = routeFrom(south, dest)

  const southUpstairs = wps.find((w) => w.type === "lift" && w.floor === 3 && w.name === south.name)
  const northUpstairs = wps.find((w) => w.type === "lift" && w.floor === 3 && /North Lift Lobby/.test(w.name))

  check("the south lobby leads back out at the south lobby", nearestApproach(route, southUpstairs) < 2)
  check("the two lobbies really are distinct places", distanceMeters(southUpstairs.coordinates, northUpstairs.coordinates) > 20)
}

group("the '— Floor N' naming convention still matches")
{
  // The convention the old rule was written for, and the reason the dash strip
  // cannot simply be deleted: here the text after the dash is the FLOOR, so the
  // names genuinely differ between storeys and only the base name lines up.
  const here = { id: "l-a-0", name: "Lift A — Floor 0", type: "lift", floor: 0, coordinates: { lat: 51.5, lng: -0.1 } }
  const there = { id: "l-a-1", name: "Lift A — Floor 1", type: "lift", floor: 1, coordinates: { lat: 51.5, lng: -0.1 } }
  // A decoy that would win on distance alone if the name tiers were dropped.
  const decoy = { id: "l-b-1", name: "Lift B — Floor 1", type: "lift", floor: 1, coordinates: { lat: 51.50002, lng: -0.1 } }
  const dest = { id: "d", name: "Clinic", type: "department", floor: 1, coordinates: { lat: 51.5008, lng: -0.1 } }

  const route = buildRoute(here.coordinates, 0, dest, [here, there, decoy, dest], "walking", [], "stepfree")
  check("Lift A upstairs is chosen over a nearer Lift B", nearestApproach(route, there) < 1)
  check("the exit step names the destination", route.steps.some((s) => s.instruction === "Exit and head to Clinic"))
}

group("the lift chosen is one that goes where you are going")
{
  // Entering a core was decided by proximity to the WALKER alone, which says
  // nothing about where that core comes up. Both failures below were live.
  const main = byId("main-entrance")

  // The Sight and Sound Centre is a separate building across Boswell Street.
  // The Morgan Stanley lift is a few steps from the Main Entrance and scores
  // 175 m to ENT against the Sight and Sound lift's 183 m, so on distance alone
  // the impossible route wins — there is no way between the two buildings on
  // Level 3 to make that 164 m second leg.
  const ent = wps.find((w) => w.name === "Ear, Nose and Throat (ENT) Outpatients")
  const entLift = routeFrom(main, ent).steps.find((s) => /^Head to/.test(s.instruction))
  check("a detached building is entered by its own lift", /Sight and Sound/.test(entLift.instruction))

  // Camelia Botnar's lift stops at Level 4. Every GOSH lift is "Lifts — <the
  // building>", so they share the base name "Lifts" and a base-name match makes
  // all of them look like they serve every floor.
  const sky = wps.find((w) => w.name === "Sky Ward")
  const skyLift = routeFrom(main, sky).steps.find((s) => /^Head to/.test(s.instruction))
  check("a lift that stops short is not offered", !/Camelia Botnar/.test(skyLift.instruction))
  check("the one that reaches the floor is", /Octav Botnar/.test(skyLift.instruction))

  // Southwood is the only core reaching Levels 8-9 besides the Nurses Home.
  const safari = wps.find((w) => w.name === "Safari Daycare")
  const safariLift = routeFrom(main, safari).steps.find((s) => /^Head to/.test(s.instruction))
  check("Level 9 is reached by a lift that serves Level 9", /Southwood/.test(safariLift.instruction))
}

group("every ward is entered by a lift in its own building")
{
  const main = byId("main-entrance")
  const expected = [
    ["Bear Ward", /Morgan Stanley/], ["Giraffe Ward", /Variety Club/],
    ["Butterfly Ward", /Octav Botnar/], ["Pelican Ward", /Premier Inn/],
    ["Magpie Ward", /Southwood/], ["Squirrel Ward", /Variety Club/],
  ]
  for (const [name, want] of expected) {
    const w = wps.find((x) => x.name === name)
    const step = routeFrom(main, w).steps.find((s) => /^Head to/.test(s.instruction))
    check(`${name} goes via ${want.source.replace(/\\/g, "")}`, want.test(step.instruction))
  }
}

group("a building that signs its own storeys is ridden by its own numbers")
{
  // UCLH's Royal London Hospital for Integrated Medicine, on the GOSH site,
  // numbers its storeys LG, G, 1-5 with G at street level: its "1" is GOSH's
  // Level 3. A lift step that said only "Level 3" sends someone to its 3.
  const main = byId("main-entrance")
  const zebra = byId("zebra-outpatients")
  const lift = routeFrom(main, zebra).steps.find((s) => s.say?.k === "lift")
  check("the step names the button its lift shows", lift?.instruction === "Take lift to Level 3, signed 1 in this building", lift?.instruction)
  check("and the spoken step carries it", lift?.say?.storey === "1")
  const enter = routeFrom(main, zebra).steps.find((s) => /^Head to/.test(s.instruction))
  check("by the building's own lift", /Royal London Hospital for Integrated Medicine/.test(enter?.instruction ?? ""), enter?.instruction)
  // GOSH's own lifts sign GOSH's numbers, so they say nothing extra.
  const bear = routeFrom(main, wps.find((x) => x.name === "Bear Ward")).steps.find((s) => s.say?.k === "lift")
  check("a GOSH lift says the GOSH level only", /^Take lift to Level \d+$/.test(bear?.instruction ?? ""), bear?.instruction)
}

group("the lift chosen is one you can walk to")
{
  // From Hippo Outpatients (RLHIM 4th floor, GOSH Level 6) to the Main
  // Entrance: the Morgan Stanley lift is nearer in a straight line, but on
  // Level 6 nothing joins the two buildings.
  const r = routeFrom(byId("hippo-outpatients"), byId("main-entrance"))
  const enter = r.steps.find((s) => /^Head to/.test(s.instruction))
  check("leaves by the RLHIM's lift", /Royal London Hospital for Integrated Medicine/.test(enter?.instruction ?? ""), enter?.instruction)
  check("the whole route follows corridors and paths", !r.approximate)
}

group("directions name places, not compass points")
{
  const { stepIn } = await import(fileURLToPath(new URL("i18n/directions.ts", SRC)))
  const door = wps.find((w) => w.name === "Main Entrance")
  const to = (name) => buildRoute(door.coordinates, door.floor, wps.find((w) => w.name === name), wps, "walking", GOSH_VENUE.trails ?? [], "stepfree", GOSH_VENUE.floorNaming)
  const all = ["Kangaroo Ward", "Pharmacy", "The Lagoon", "Echo / ECG"].flatMap((n) => to(n).steps.map((s) => stepIn(s.say, "en")))
  check("no 'north-east' indoors", !all.some((t) => /\bHead (north|south|east|west)/i.test(t)), all)
  const k = stepIn(to("Kangaroo Ward").steps[0].say, "en")
  check("a place walked past is named", /^Head to Kangaroo Ward, past /.test(k), k)
  const pl = stepIn(to("Kangaroo Ward").steps[0].say, "pl")
  check("and in other languages", /obok:/.test(pl), pl)
  const short = to("The Lagoon").steps[0].say
  check("the landmark is not the destination itself", short.past !== "The Lagoon")
}

report()
