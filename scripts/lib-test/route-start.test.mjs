// Checks where a route starts when the walker has not said (src/lib/
// route-start.ts): their live position when there is one, else the venue's
// main entrance, else the centre of the site — each labelled as what it is —
// and that "main entrance" is never the ambulance door.
//
// Run: node scripts/lib-test/route-start.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const SRC = new URL("../../src/lib/", import.meta.url)
const { mainEntrance, arrivalEntrance, nearbyStarts, resolveRouteStart, formatMinutes, startIsReal, UNKNOWN } = await import(fileURLToPath(new URL("route-start.ts", SRC)))
const { GOSH_VENUE } = await import(fileURLToPath(new URL("venues/gosh.ts", SRC)))
const { parseTrip, TRIP_TTL_MS } = await import(fileURLToPath(new URL("trip-memory.ts", SRC)))
const { matchSign } = await import(fileURLToPath(new URL("sign-reader-client.ts", SRC)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const wp = (id, name, type, floor = 0, lat = 51.5, lng = -0.12) => ({ id, name, type, floor, coordinates: { lat, lng } })
const venue = { venueCenter: { lat: 51.5231, lng: -0.1203 }, venueName: "Test Hospital", openingFloor: 0, currentFloor: 0 }

group("mainEntrance")
{
  const gosh = mainEntrance(GOSH_VENUE.waypoints, 0)
  check("GOSH's main entrance is the Main Entrance", gosh?.name === "Main Entrance", gosh?.name)
  check("not the ambulance door when a public one exists", mainEntrance([wp("a", "Ambulance Entrance", "exit"), wp("b", "Side Entrance", "exit")])?.id === "b")
  check("the ambulance door when it is the only one", mainEntrance([wp("a", "Ambulance Entrance", "exit")])?.id === "a")
  check("'main' anywhere in the name wins", mainEntrance([wp("a", "East Entrance", "exit"), wp("b", "Entrance (main)", "exit")])?.id === "b")
  check("the opening floor breaks a tie", mainEntrance([wp("a", "Entrance", "exit", 1), wp("b", "Entrance", "exit", 0)], 0)?.id === "b")
  check("list order breaks the last tie", mainEntrance([wp("a", "North Entrance", "exit"), wp("b", "South Entrance", "exit")])?.id === "a")
  check("no entrances gives null", mainEntrance([wp("r", "Reception", "reception")]) === null)
  check("OpenStreetMap's 'Main entrance' spelling counts", mainEntrance([wp("a", "Entrance", "exit"), wp("b", "Main entrance", "exit")])?.id === "b")
}

group("resolveRouteStart")
{
  const door = wp("door", "Main Entrance", "exit", 0, 51.5231, -0.1206)
  const ward = wp("ward", "Kangaroo Ward", "ward", 2)
  const waypoints = [ward, door, wp("amb", "Ambulance Entrance", "exit")]
  const here = { lat: 51.52, lng: -0.11 }

  const chosen = resolveRouteStart({ origin: ward, position: here, location: "active", waypoints, ...venue })
  check("a chosen place wins over everything", chosen.kind === "chosen" && chosen.waypoint === ward && chosen.floor === 2 && chosen.label === "Kangaroo Ward")

  const live = resolveRouteStart({ origin: null, position: here, location: "active", waypoints, ...venue, currentFloor: 1 })
  check("a live position is 'Your location' on the current floor", live.kind === "live" && live.coordinates === here && live.floor === 1 && live.label === "Your location" && !live.note)

  const off = resolveRouteStart({ origin: null, position: null, location: "denied", waypoints, ...venue })
  check("location off starts at the main entrance", off.kind === "entrance" && off.waypoint === door && off.coordinates === door.coordinates && off.floor === 0)
  check("and says so", off.label === "Main Entrance" && off.note === "location is off")

  const waiting = resolveRouteStart({ origin: null, position: null, location: "requesting", waypoints, ...venue })
  check("no fix yet says it is still looking", waiting.kind === "entrance" && waiting.note === "finding your location")

  const centre = resolveRouteStart({ origin: null, position: null, location: "denied", waypoints: [ward], ...venue })
  check("no entrance falls back to the centre of the site, named", centre.kind === "centre" && centre.coordinates === venue.venueCenter && centre.waypoint === null && centre.label === "Centre of Test Hospital" && centre.note === "location is off")
  check("the centre stand-in keeps the current floor", resolveRouteStart({ origin: null, position: null, location: "denied", waypoints: [], ...venue, currentFloor: 3 }).floor === 3)
}

group("formatMinutes")
{
  check("a measured route is plain", formatMinutes({ estimatedMinutes: 3, approximate: false }) === "3 min")
  check("a route with an unmapped stretch is marked", formatMinutes({ estimatedMinutes: 1, approximate: true }) === "~1 min")
  check("absent flag reads as measured", formatMinutes({ estimatedMinutes: 2 }) === "2 min")
  check("a route of no length has no time, not a made-up minute", formatMinutes({ estimatedMinutes: 1, totalDistance: 0 }) === UNKNOWN && UNKNOWN === "—")
  check("a route with length keeps its time", formatMinutes({ estimatedMinutes: 4, totalDistance: 310 }) === "4 min")
  check("an hour or more reads in hours", formatMinutes({ estimatedMinutes: 135 }) === "2 h 15 min" && formatMinutes({ estimatedMinutes: 120 }) === "2 h" && formatMinutes({ estimatedMinutes: 59 }) === "59 min")
  check("a long guess is still marked", formatMinutes({ estimatedMinutes: 5003, approximate: true, totalDistance: 400200 }) === "~83 h 23 min")
}

group("startIsReal (journeys out of the building)")
{
  check("a picked place is a real start", startIsReal({ kind: "chosen" }, 0))
  check("a live fix is a real start", startIsReal({ kind: "live" }, 8))
  check("the demo position on site is not", !startIsReal({ kind: "live" }, 0))
  check("the entrance standing in for an unknown position is not", !startIsReal({ kind: "entrance" }, 5))
  check("the centre of the site is not", !startIsReal({ kind: "centre" }, 5))
}

group("guessing where someone is inside")
{
  const main = wp("m", "Main Entrance", "exit", 0, 51.5231, -0.1203)
  const east = wp("e", "East Entrance", "exit", 0, 51.5231, -0.1193)
  const amb = wp("a", "Ambulance Entrance", "exit", 0, 51.5236, -0.1203)
  const rec = wp("r", "Main Reception", "reception", 0, 51.5232, -0.1203)
  const lift = wp("l", "Lift Lobby", "lift", 0, 51.5232, -0.1202)
  const ward = wp("w", "Kangaroo Ward", "ward", 2, 51.5233, -0.1200)
  const all = [main, east, amb, rec, lift, ward]
  const base = { ...venue, origin: null, location: "active", waypoints: all }
  const onSite = { lat: 51.5232, lng: -0.1201 }

  const rough = resolveRouteStart({ ...base, position: onSite, positionAccuracy: 40 })
  check("rough GPS at the hospital is not 'Your location'", rough.kind === "entrance" && rough.uncertain === true && rough.note === "location is rough indoors", rough.kind)
  const good = resolveRouteStart({ ...base, position: onSite, positionAccuracy: 8 })
  check("good GPS is", good.kind === "live" && !good.uncertain)
  const far = resolveRouteStart({ ...base, position: { lat: 53.48, lng: -2.24 }, positionAccuracy: 40 })
  check("rough GPS far away still counts (planning from home)", far.kind === "live")
  const qr = resolveRouteStart({ ...base, position: onSite, positionAccuracy: 1 })
  check("a scanned poster is exact", qr.kind === "live")
  const came = resolveRouteStart({ ...base, position: onSite, positionAccuracy: 40, arrivedBy: east })
  check("the door they came in by is the guess", came.kind === "arrived" && came.waypoint?.id === "e" && came.uncertain === true)

  const t = 1_800_000_000_000
  const fix = (lat, lng, accuracy, at = t) => ({ lat, lng, accuracy, at })
  check("the door nearest the last good fix", arrivalEntrance(fix(51.5231, -0.11935, 6, t - 60_000), fix(51.5232, -0.1199, 45), all, t)?.id === "e")
  check("not while GPS is still good (still outside)", arrivalEntrance(fix(51.5231, -0.11935, 6), fix(51.5231, -0.1194, 8), all, t) === null)
  check("not from a fix far from any door", arrivalEntrance(fix(51.5250, -0.1250, 6), fix(51.5232, -0.1199, 45), all, t) === null)
  check("not from an old fix", arrivalEntrance(fix(51.5231, -0.11935, 6, t - 2 * 3600_000), fix(51.5232, -0.1199, 45), all, t) === null)
  check("never the ambulance door", arrivalEntrance(fix(51.5236, -0.1203, 5), fix(51.5232, -0.1199, 45), all, t)?.id !== "a")

  const near = nearbyStarts({ lat: 51.5232, lng: -0.1203 }, 0, all)
  check("places to tap: nearest first", near[0]?.id === "r", near.map((w) => w.name))
  check("no lifts or ambulance doors to tap", !near.some((w) => w.type === "lift" || /ambulance/i.test(w.name)))
  const backRoom = nearbyStarts({ lat: 51.5232, lng: -0.1203 }, 0, [rec, wp("lb", "Loading Bay", "other", 0, 51.5232, -0.1203), wp("pl", "Patient Laundry", "other", 0, 51.5232, -0.1203)])
  check("no loading bays or laundries to tap", backRoom.length === 1 && backRoom[0].id === "r", backRoom.map((w) => w.name))
  const up = wp("u", "Clinic Upstairs", "department", 3, 51.5232, -0.1203)
  const down = wp("d", "Clinic Here", "department", 0, 51.52321, -0.1203)
  const twoFloors = nearbyStarts({ lat: 51.5232, lng: -0.1203 }, 0, [up, down])
  check("the same floor comes first", twoFloors[0]?.id === "d", twoFloors.map((w) => w.id))
}

group("a photo of a sign says where you are")
{
  const g = GOSH_VENUE.waypoints
  const at = (names) => matchSign(names, g, "Great Ormond Street Hospital")?.name ?? null
  check("a ward sign", at(["Kangaroo Ward"]) === "Kangaroo Ward", at(["Kangaroo Ward"]))
  check("as printed, in capitals", at(["KANGAROO WARD", "Premier Inn Clinical Building"]) === "Kangaroo Ward")
  check("a sign the map does not know is no match", at(["Zzyzx Suite"]) === null)
  check("nothing read is no match", at([]) === null)
}

group("trip memory")
{
  const now = 1_800_000_000_000
  const trip = { venueId: "gosh", venueName: "Great Ormond Street Hospital", placeId: "kangaroo", placeName: "Kangaroo Ward", savedAt: now - 1000 }
  check("a fresh trip is read back", parseTrip(JSON.stringify(trip), now)?.placeName === "Kangaroo Ward")
  check("a trip older than half a day is dropped", parseTrip(JSON.stringify({ ...trip, savedAt: now - TRIP_TTL_MS - 1 }), now) === null)
  check("a malformed trip is dropped", parseTrip("{not json", now) === null && parseTrip(JSON.stringify({ ...trip, placeId: 3 }), now) === null)
  check("nothing stored gives null", parseTrip(null, now) === null)
  check("a trip dated in the future is dropped", parseTrip(JSON.stringify({ ...trip, savedAt: now + 3_600_000 }), now) === null)
}

report()
