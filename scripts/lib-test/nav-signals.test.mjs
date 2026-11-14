// Checks the evidence the map learns from (src/lib/nav-signals.ts): where
// someone left a route and which way it was going, "Can't go this way"
// reports, and arrivals at public places. Above all, that none of it says
// where anyone was going.
//
// Run: node scripts/lib-test/nav-signals.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const N = await import(fileURLToPath(new URL("../../src/lib/nav-signals.ts", import.meta.url)))
const { distanceMeters } = await import(fileURLToPath(new URL("../../src/lib/routing.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const LAT0 = 51.5, LNG0 = -0.1
const M_PER_LAT = 111320
const M_PER_LNG = M_PER_LAT * Math.cos((LAT0 * Math.PI) / 180)
const at = (x, y) => ({ lat: LAT0 + y / M_PER_LAT, lng: LNG0 + x / M_PER_LNG })
// A route east 100 m, then north 100 m, to the destination.
const route = [at(0, 0), at(100, 0), at(100, 100)]
const dest = at(100, 100)

group("which way the route was going")
{
  const p = N.pointAlong(route, at(10, 3), 12)
  check("12 m on from the nearest point of the route", p && distanceMeters(p, at(22, 0)) < 0.5, JSON.stringify(p))
  const round = N.pointAlong(route, at(95, 0), 12)
  check("round a corner", round && distanceMeters(round, at(100, 7)) < 0.5, JSON.stringify(round))
  check("nothing past the end", N.pointAlong(route, at(100, 95), 12) === null)
}

group("leaving the route")
{
  const s = N.offRouteSignal({ geometry: route, destination: dest, at: at(40, 30), leftAt: at(30, 0), audience: "visitor" })
  check("where they are, where they left it, and the way ahead", s && s.at && s.leftAt && s.ahead && distanceMeters(s.ahead, at(42, 0)) < 0.5)
  check("from a visitor", s?.audience === "visitor")
  check("positions rounded to about a metre", String(s.at.lat).split(".")[1].length <= N.COORD_DECIMALS)
  check("never near the destination: there", N.offRouteSignal({ geometry: route, destination: dest, at: at(100, 80), audience: "visitor" }) === null)
  check("never near the destination: left there", N.offRouteSignal({ geometry: route, destination: dest, at: at(60, 80), leftAt: at(100, 90), audience: "visitor" }) === null)
  const close = N.offRouteSignal({ geometry: route, destination: dest, at: at(70, 70), leftAt: at(100, 65), audience: "staff" })
  check("the way ahead is left out when it points at the destination", close && !close.ahead && close.audience === "staff")
  const told = N.offRouteSignal({ geometry: route, destination: dest, at: at(20, 0), audience: "visitor", reason: "staff", reported: true })
  check("a report carries its reason", told?.reported === true && told.reason === "staff")
}

group("arriving")
{
  const reception = { id: "rec", name: "Main reception", type: "reception", coordinates: at(0, 0), floor: 0 }
  const ward = { id: "w9", name: "Ward 9", type: "ward", coordinates: at(0, 0), floor: 0 }
  const a = N.arrivalSignal(reception, at(4, 3), "visitor")
  check("at a reception: where they stopped and the pin", a?.waypointId === "rec" && a.pin && a.at)
  check("never for a ward", N.arrivalSignal(ward, at(4, 3), "visitor") === null)
  check("never for a department or clinic", N.arrivalSignal({ ...ward, type: "department" }, at(1, 1), "visitor") === null)
  check("not when they stopped far from it", N.arrivalSignal(reception, at(80, 0), "visitor") === null)
}

group("checked again on the server")
{
  const ok = N.parseOffRoute({ at: at(10, 10), leftAt: at(0, 0), ahead: at(12, 0), reason: "locked", reported: true, audience: "staff" })
  check("a good one is kept", ok?.reason === "locked" && ok.reported && ok.audience === "staff")
  check("an unknown reason is dropped, not stored", N.parseOffRoute({ at: at(1, 1), reason: "<script>" })?.reason === undefined)
  check("anything not 'staff' is a visitor", N.parseOffRoute({ at: at(1, 1), audience: "admin" })?.audience === "visitor")
  check("a missing position is refused", N.parseOffRoute({ leftAt: at(0, 0) }) === null)
  check("a broken position is refused", N.parseOffRoute({ at: at(0, 0), ahead: { lat: "x" } }) === null)
  check("a signal spread over the city is refused", N.parseOffRoute({ at: at(0, 0), leftAt: at(900, 0) }) === null)
  const r = N.parseOffRoute({ at: { lat: 51.123456789, lng: -0.123456789 } })
  check("positions are rounded on the server too", r.at.lat === 51.12346 && r.at.lng === -0.12346)
  check("an arrival at a ward is refused even if sent", N.parseArrival({ waypointId: "w", type: "ward", pin: at(0, 0), at: at(1, 1) }) === null)
  check("an arrival at a toilet is kept", N.parseArrival({ waypointId: "t", type: "toilet", pin: at(0, 0), at: at(1, 1) })?.type === "toilet")
  check("an arrival far from its pin is refused", N.parseArrival({ waypointId: "t", type: "toilet", pin: at(0, 0), at: at(200, 0) }) === null)
}

report()
