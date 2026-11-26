// Checks routing for everyone (src/lib/routing.ts, buildRoute's `access`): a
// visitor is kept out of staff-only areas and corridors, everyone out of closed
// ones, a member of staff gets the staff shortcut and is told it is one, and
// what the map has learned steers a route without ever cutting one.
//
// The floor: two corridors from A (west) to B (east). The short one runs
// straight across the middle; the long one goes round by the south.
//
//   A ──────── staff area ──────── B        y = 0
//   │                              │
//   └──────────────────────────────┘        y = -40
//
// Run: node scripts/lib-test/access-routing.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const SRC = new URL("../../src/lib/", import.meta.url)
const R = await import(fileURLToPath(new URL("routing.ts", SRC)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const LAT0 = 51.5, LNG0 = -0.1
const M_PER_LAT = 111320
const M_PER_LNG = M_PER_LAT * Math.cos((LAT0 * Math.PI) / 180)
// x east, y north, in metres from an origin.
const at = (x, y) => ({ lat: LAT0 + y / M_PER_LAT, lng: LNG0 + x / M_PER_LNG })
const rect = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)]

const A = at(0, 0), B = at(100, 0)
const short = { id: "short", floor: 0, points: [at(0, 0), at(50, 0), at(100, 0)] }
const long = { id: "long", floor: 0, points: [at(0, 0), at(0, -40), at(100, -40), at(100, 0)] }
const trails = [short, long]
const dest = { id: "b", name: "Clinic B", type: "department", coordinates: B, floor: 0 }
const staffArea = { id: "back", floor: 0, polygon: rect(40, -5, 60, 5), kind: "staff", label: "the theatre corridor" }
const closedArea = { ...staffArea, id: "works", kind: "closed", label: undefined }

const route = (access, t = trails, to = dest, from = A, wps = [to]) => R.buildRoute(from, 0, to, wps, "walking", t, "stepfree", undefined, access)

group("a visitor is kept out of a staff-only area")
{
  const open = route(undefined)
  check("with nothing marked, the short way (100 m)", Math.abs(open.totalDistance - 100) <= 1, open.totalDistance)
  const visitor = route({ areas: [staffArea] })
  check("a visitor goes the long way round (180 m)", Math.abs(visitor.totalDistance - 180) <= 1, visitor.totalDistance)
  check("and it is a mapped route, not a guess", !visitor.approximate && visitor.restricted === undefined)
  check("never entering the area", !visitor.geometry.some((p, i) => i > 0 && R.segmentHitsArea(visitor.geometry[i - 1], p, staffArea)))
}

group("someone who works there gets the staff way, and is told so")
{
  const staff = route({ areas: [staffArea], staff: true })
  check("the short way", Math.abs(staff.totalDistance - 100) <= 1, staff.totalDistance)
  check("marked as a staff route", staff.restricted === "staff-path")
  check("and the directions name the staff area", staff.steps[0].instruction.includes("through the theatre corridor"), staff.steps[0].instruction)
}

group("a closed area is avoided by everyone")
{
  const visitor = route({ areas: [closedArea] })
  const staff = route({ areas: [closedArea], staff: true })
  check("visitor", Math.abs(visitor.totalDistance - 180) <= 1, visitor.totalDistance)
  check("staff too", Math.abs(staff.totalDistance - 180) <= 1, staff.totalDistance)
}

group("an area that has expired no longer applies")
{
  const lifted = route({ areas: [{ ...closedArea, until: "2026-01-01T00:00:00Z" }], now: Date.parse("2026-02-01T00:00:00Z") })
  const inForce = route({ areas: [{ ...closedArea, until: "2026-03-01T00:00:00Z" }], now: Date.parse("2026-02-01T00:00:00Z") })
  check("after its time, the short way again", Math.abs(lifted.totalDistance - 100) <= 1, lifted.totalDistance)
  check("before it, still avoided", Math.abs(inForce.totalDistance - 180) <= 1, inForce.totalDistance)
}

group("a place behind a staff door can still be reached")
{
  const office = { id: "office", name: "Ward office", type: "other", coordinates: at(50, 0), floor: 0 }
  const r = route({ areas: [staffArea] }, trails, office, A, [office])
  check("routed into the area it ends in", r.totalDistance <= 52 && !r.approximate, `${r.totalDistance} m`)
  check("without an access warning", r.restricted === undefined)
}

group("when the only way is through, the visitor is told to ask")
{
  const r = route({ areas: [staffArea] }, [short])
  check("no public path", r.restricted === "no-public-path")
  check("a direction guide, not a route", r.approximate === true)
  check("telling them to ask", r.steps[0].instruction.includes("staff only") && r.steps[0].instruction.includes("ask at reception"), r.steps[0].instruction)
}

group("a corridor marked for staff is one too")
{
  const staffCorridor = { ...short, access: "staff" }
  const visitor = route(undefined, [staffCorridor, long])
  const staff = route({ staff: true }, [staffCorridor, long])
  check("a visitor goes round", Math.abs(visitor.totalDistance - 180) <= 1, visitor.totalDistance)
  check("staff take it", Math.abs(staff.totalDistance - 100) <= 1, staff.totalDistance)
  check("and are told", staff.restricted === "staff-path")
}

group("a staff lift is not a visitor's lift")
{
  const up = { id: "up", name: "Ward 9", type: "ward", coordinates: at(100, 0), floor: 1 }
  const staffLift0 = { id: "sl0", name: "Lift S", type: "lift", coordinates: at(50, 0), floor: 0 }
  const staffLift1 = { id: "sl1", name: "Lift S", type: "lift", coordinates: at(50, 0), floor: 1 }
  const lift0 = { id: "l0", name: "Lift P", type: "lift", coordinates: at(0, -40), floor: 0 }
  const lift1 = { id: "l1", name: "Lift P", type: "lift", coordinates: at(0, -40), floor: 1 }
  const upstairs = { id: "f1", floor: 1, points: [at(0, -40), at(0, 0), at(50, 0), at(100, 0)] }
  const wps = [up, staffLift0, staffLift1, lift0, lift1]
  const visitor = R.buildRoute(A, 0, up, wps, "walking", [...trails, upstairs], "stepfree", undefined, { areas: [staffArea] })
  const staff = R.buildRoute(A, 0, up, wps, "walking", [...trails, upstairs], "stepfree", undefined, { areas: [staffArea], staff: true })
  check("a visitor uses the public lift", visitor.steps[0].waypoint?.id === "l0", visitor.steps[0].instruction)
  check("staff may use the staff lift", staff.steps[0].waypoint?.id === "sl0", staff.steps[0].instruction)
}

group("what the map has learned steers, never cuts")
{
  // 30 m of the short corridor at 5x is 120 m extra: dearer than going round.
  const zone = { floor: 0, center: at(50, 0), radiusM: 15, visitor: 5, staff: 1 }
  const visitor = route({ zones: [zone] })
  const staff = route({ zones: [zone], staff: true })
  check("visitors keep turning back there, so a visitor goes round", Math.abs(visitor.totalDistance - 180) <= 1, visitor.totalDistance)
  check("staff are unaffected", Math.abs(staff.totalDistance - 100) <= 1, staff.totalDistance)
  check("no access warning: it is a preference, not a rule", visitor.restricted === undefined)
  // Only one way: the costliest zone still leaves it open.
  const onlyWay = route({ zones: [{ ...zone, visitor: 1000 }] }, [short])
  check("with no other way the route still goes through", Math.abs(onlyWay.totalDistance - 100) <= 1 && !onlyWay.approximate, onlyWay.totalDistance)
  check("costs are bounded", R.costMultiplier(at(45, 0), at(55, 0), [{ ...zone, visitor: 1000 }], false) === R.LEARNED_COST_MAX &&
    R.costMultiplier(at(45, 0), at(55, 0), [{ ...zone, visitor: 0.01 }], false) === R.LEARNED_COST_MIN)
  // A cheaper corridor wins when the lengths are close: one 12 m south, 116 m
  // long, that people take on their own, with zones that cover it and not the
  // short one.
  const near = { id: "near", floor: 0, points: [at(0, 0), at(5, -12), at(95, -12), at(100, 0)] }
  const liked = route({ zones: [10, 30, 50, 70, 90].map((x) => ({ floor: 0, center: at(x, -12), radiusM: 10, visitor: 0.8, staff: 0.8 })) }, [short, near])
  check("a corridor people choose on their own can win", Math.abs(liked.totalDistance - 116) <= 1, liked.totalDistance)
  const notLiked = route({}, [short, near])
  check("and without that, the short one", Math.abs(notLiked.totalDistance - 100) <= 1, notLiked.totalDistance)
  // Only the stretch inside the zone is charged.
  const m = R.costMultiplier(at(0, 0), at(100, 0), [{ ...zone, radiusM: 5, visitor: 2 }], false)
  check("a 10 m zone on a 100 m corridor adds 10 m", Math.abs(m - 1.1) < 1e-6, m)
}

group("geometry helpers")
{
  check("inside", R.insidePolygon(at(50, 0), staffArea.polygon) && !R.insidePolygon(at(70, 0), staffArea.polygon))
  check("a segment crossing an area hits it", R.segmentHitsArea(at(30, 0), at(70, 0), staffArea))
  check("one passing by does not", !R.segmentHitsArea(at(30, 10), at(70, 10), staffArea))
  check("a degenerate area never applies", !R.areaApplies({ ...staffArea, polygon: [A, B] }))
}

report()
