// Checks what the map learns from being used (src/lib/learning/aggregate.ts):
// that it needs several phones to agree before it does anything, that old
// evidence fades, that a closure lifts on its own, that what visitors avoid
// does not change staff routes, and that bigger changes become suggestions
// for a person rather than edits.
//
// Run: node scripts/lib-test/learning.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const L = await import(fileURLToPath(new URL("../../src/lib/learning/aggregate.ts", import.meta.url)))
const R = await import(fileURLToPath(new URL("../../src/lib/routing.ts", import.meta.url)))
const N = await import(fileURLToPath(new URL("../../src/lib/learning/notes.ts", import.meta.url)))
const P = await import(fileURLToPath(new URL("../../src/lib/learning/picks.ts", import.meta.url)))
const A = await import(fileURLToPath(new URL("../../src/lib/audience.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const LAT0 = 51.5, LNG0 = -0.1
const M_PER_LAT = 111320
const M_PER_LNG = M_PER_LAT * Math.cos((LAT0 * Math.PI) / 180)
const at = (x, y) => ({ lat: LAT0 + y / M_PER_LAT, lng: LNG0 + x / M_PER_LNG })
const NOW = Date.parse("2026-11-14T12:00:00Z")
const H = 3_600_000, D = 24 * H

// Someone left a route at (x, y), which was heading on to `ahead`.
const left = (device, ahead, o = {}) => ({
  device,
  kind: "off_route",
  floor: 0,
  at: NOW - (o.ageMs ?? H),
  payload: { audience: o.audience ?? "visitor", at: at(ahead[0] - 30, ahead[1] + 30), leftAt: at(ahead[0] - 12, ahead[1]), ahead: at(...ahead), ...(o.reason ? { reason: o.reason, reported: true } : {}) },
})
const walk = (device, points, o = {}) => ({ device, kind: "trail", floor: 0, at: NOW - (o.ageMs ?? H), payload: { audience: o.audience ?? "visitor", points: points.map((p) => at(...p)) } })
const devices = (n, f) => Array.from({ length: n }, (_, i) => f(`d${i}`))

group("several phones must agree")
{
  check("two phones are not enough", L.aggregate("v", devices(2, (d) => left(d, [50, 0])), {}, NOW).zones.length === 0)
  check("one phone saying it ten times is still one", L.aggregate("v", Array.from({ length: 10 }, () => left("same", [50, 0])), {}, NOW).zones.length === 0)
  const three = L.aggregate("v", devices(3, (d) => left(d, [50, 0])), {}, NOW)
  check("three phones make a zone", three.zones.length === 1)
  check("dearer for visitors", three.zones[0].visitor > 1)
  check("not for staff, who were not the ones turning away", three.zones[0].staff === 1)
  check("within routing's bounds", three.zones.every((z) => z.visitor <= R.LEARNED_COST_MAX && z.staff >= 1))
  check("no device ids in what is published", !JSON.stringify(three).includes("d0"))
}

group("old evidence fades")
{
  const fresh = L.aggregate("v", devices(4, (d) => left(d, [50, 0])), {}, NOW).zones[0]
  const old = L.aggregate("v", devices(4, (d) => left(d, [50, 0], { ageMs: 60 * D })), {}, NOW).zones[0]
  check("a two-month-old pattern counts for less", old.visitor < fresh.visitor, `${old.visitor} vs ${fresh.visitor}`)
}

group("a door reported shut closes for a day, then lifts")
{
  const shut = devices(2, (d) => left(d, [50, 0], { reason: "locked", ageMs: 2 * H }))
  const layer = L.aggregate("v", shut, {}, NOW)
  check("two phones within a few hours close it", layer.closures.length === 1 && layer.closures[0].kind === "closed")
  check("until a day after the last report", Date.parse(layer.closures[0].until) === NOW - 2 * H + 24 * H)
  check("a closure needs no third phone, but a zone does", layer.zones.length === 0)
  check("a day later it has lifted", L.aggregate("v", shut, {}, NOW + 23 * H).closures.length === 0)
  check("reports far apart in time do not close it", L.aggregate("v", [left("a", [50, 0], { reason: "closed", ageMs: 30 * H }), left("b", [50, 0], { reason: "closed", ageMs: H })], {}, NOW).closures.length === 0)
}

group("bigger changes are suggestions for a person")
{
  const staffy = [left("a", [50, 0], { reason: "staff" }), left("b", [50, 0], { reason: "staff" }), left("c", [50, 0])]
  const s = L.aggregate("v", staffy, {}, NOW).suggestions.find((x) => x.kind === "staff-area")
  check("visitors saying 'staff only' suggest a staff area", s && s.polygon?.length === 4 && s.devices === 3 && s.reports === 2)
  check("explained in words", /2 visitors said this way is staff only/.test(s.why))
  check("once decided, not offered again", !L.aggregate("v", staffy, { decided: new Set([s.id]) }, NOW).suggestions.some((x) => x.id === s.id))
  const longShut = [left("a", [50, 0], { reason: "closed", ageMs: 6 * D }), left("b", [50, 0], { reason: "locked", ageMs: 3 * D }), left("c", [50, 0], { reason: "closed", ageMs: H })]
  check("shut for days suggests a permanent closure", L.aggregate("v", longShut, {}, NOW).suggestions.some((x) => x.kind === "closed-area"))
}

group("walks show corridors missing from the map, and areas open again")
{
  const network = [{ id: "n", floor: 0, points: [at(0, 0), at(100, 0)] }]
  const along = (d) => walk(d, [[0, 0], [0, 30], [40, 30], [40, 0]])
  const found = L.aggregate("v", devices(3, along), { trails: network }, NOW).suggestions.filter((x) => x.kind === "new-corridor")
  check("three people walking where there is no corridor", found.length >= 1 && found[0].path.length >= 3, JSON.stringify(found.map((f) => f.path?.length)))
  check("two are not enough", !L.aggregate("v", devices(2, along), { trails: network }, NOW).suggestions.some((x) => x.kind === "new-corridor"))
  check("walking the mapped corridor suggests nothing", !L.aggregate("v", devices(5, (d) => walk(d, [[0, 0], [100, 0]])), { trails: network }, NOW).suggestions.length)

  const closed = { id: "works", floor: 0, kind: "closed", polygon: [at(40, -5), at(60, -5), at(60, 5), at(40, 5)], label: "the old link" }
  const through = L.aggregate("v", devices(3, (d) => walk(d, [[0, 0], [100, 0]])), { trails: network, areas: [closed] }, NOW).suggestions
  check("people walking through a closed area suggest it is open again", through.some((x) => x.kind === "open-again" && x.areaId === "works" && /the old link/.test(x.why)))
  const staffArea = { ...closed, id: "theatres", kind: "staff" }
  const staffOnly = L.aggregate("v", devices(3, (d) => walk(d, [[0, 0], [100, 0]], { audience: "staff" })), { trails: network, areas: [staffArea] }, NOW).suggestions
  check("staff walking through a staff area is no news", !staffOnly.some((x) => x.kind === "open-again"))
}

group("pins and searches")
{
  const arrive = (d, x) => ({ device: d, kind: "arrival", floor: 0, at: NOW - H, payload: { waypointId: "rec", type: "reception", pin: at(0, 0), at: at(x, 0), audience: "visitor" } })
  const moved = L.aggregate("v", devices(3, (d) => arrive(d, 15)), { waypoints: [{ id: "rec", name: "Main reception", coordinates: at(0, 0), floor: 0 }] }, NOW).suggestions.find((x) => x.kind === "move-pin")
  check("people stopping 15 m away suggest moving the pin", moved && R.distanceMeters(moved.to, at(15, 0)) < 1 && /Main reception/.test(moved.why))
  check("3 m away is the pin's own spot", !L.aggregate("v", devices(3, (d) => arrive(d, 3)), {}, NOW).suggestions.length)
  const misses = L.aggregate("v", [], { misses: [{ query: "Chapel", count: 7, lastSeen: NOW }, { query: "x", count: 2, lastSeen: NOW }] }, NOW).suggestions
  check("a place searched for often and not found", misses.length === 1 && misses[0].kind === "missing-place" && misses[0].query === "Chapel")
}

group("and routing follows what was learned")
{
  // The floor from access-routing.test.mjs: a short corridor across, a long
  // one round by the south.
  const short = { id: "short", floor: 0, points: [at(0, 0), at(50, 0), at(100, 0)] }
  const long = { id: "long", floor: 0, points: [at(0, 0), at(0, -40), at(100, -40), at(100, 0)] }
  const dest = { id: "b", name: "Clinic B", type: "department", coordinates: at(100, 0), floor: 0 }
  const layer = L.aggregate("v", devices(6, (d) => left(d, [50, 0])), {}, NOW)
  const pub = L.publicLayer(layer)
  const visitor = R.buildRoute(at(0, 0), 0, dest, [dest], "walking", [short, long], "stepfree", undefined, { zones: pub.zones, areas: pub.areas })
  const staff = R.buildRoute(at(0, 0), 0, dest, [dest], "walking", [short, long], "stepfree", undefined, { zones: pub.zones, areas: pub.areas, staff: true })
  check("visitors are now sent round", Math.abs(visitor.totalDistance - 180) <= 1, visitor.totalDistance)
  check("staff still go straight", Math.abs(staff.totalDistance - 100) <= 1, staff.totalDistance)
  check("a phone gets no suggestions", !("suggestions" in pub))
}


group("what visitors wrote, read by AI, stays a suggestion")
{
  const scrubbed = N.scrub("Locked door near pharmacy, call me on 07700 900123 or jo.bloggs@example.com, NHS no 4857773456")
  check("emails and phone and NHS numbers are taken out before sending", !/07700|900123|example\.com|4857773456/.test(scrubbed) && /pharmacy/.test(scrubbed), scrubbed)
  const notes = [
    { id: "11", topic: "route", message: "The door by the pharmacy is locked after 8pm, had to go round", createdAt: NOW - D },
    { id: "12", topic: "route", message: "Pharmacy corridor door locked in the evening", createdAt: NOW - H },
    { id: "13", topic: "map", message: "Lovely staff, thank you", createdAt: NOW },
  ]
  const msg = N.notesMessage("Test Hospital", ["Pharmacy", "Main Entrance", "Pharmacy"], notes)
  check("notes are numbered for the answer to cite", /1\. \[route\] The door by the pharmacy/.test(msg) && /3\. \[map\] Lovely staff/.test(msg))
  check("known places are listed once each", (msg.match(/Pharmacy;/g) ?? []).length === 1)
  check("the same notes give the same key in any order", N.notesKey(notes) === N.notesKey([...notes].reverse()))
  const answer = {
    proposals: [
      { change: "closed-at-times", place: "Pharmacy corridor door", hours: "after 20:00", summary: "Visitors find the door by the pharmacy locked in the evening.", notes: [1, 2] },
      { change: "teleport", place: "x", hours: "", summary: "", notes: [1] },
      { change: "other", place: "Somewhere", hours: "", summary: "Cites a note that does not exist.", notes: [9] },
    ],
  }
  const out = N.proposalsToSuggestions(answer, notes)
  check("a sound proposal becomes one suggestion", out.length === 1 && out[0].kind === "ai-note" && out[0].reports === 2)
  check("which says what, where, when, and that AI read it", /Closed at times: Pharmacy corridor door \(after 20:00\)/.test(out[0].why) && /read by AI: check before acting/.test(out[0].why), out[0]?.why)
  check("an unknown change or a made-up note is dropped", !out.some((x) => /teleport|Somewhere/.test(x.why)))
  check("nothing usable in a broken answer", N.proposalsToSuggestions({ nope: 1 }, notes).length === 0 && N.proposalsToSuggestions(null, notes).length === 0)
  check("the schema forbids extra fields", N.PROPOSALS_SCHEMA.additionalProperties === false && N.PROPOSALS_SCHEMA.properties.proposals.items.additionalProperties === false)
}

group("what people go to (Visiting / Working here)")
{
  const row = (waypointId, audience, n, age = 0) => ({ waypointId, audience, n, age })
  const pop = P.rankPicks([
    row("kangaroo", "visitor", 6), row("lagoon", "visitor", 3, 1), row("pharmacy", "visitor", 2),
    row("theatres", "staff", 9), row("kangaroo", "staff", 3), row("mess", "staff", 4, 80),
  ])
  check("visitors' places, most first", JSON.stringify(pop.visitor) === JSON.stringify(["kangaroo", "lagoon"]), pop.visitor)
  check("fewer than three starts is not enough", !pop.visitor.includes("pharmacy"))
  check("staff counted apart from visitors", pop.staff[0] === "theatres" && !pop.visitor.includes("theatres"))
  check("old starts count less", pop.staff.indexOf("mess") > pop.staff.indexOf("kangaroo"), pop.staff)

  const wp = (id, name, type = "other") => ({ id, name, type, floor: 0, coordinates: { lat: 51.5, lng: -0.1 } })
  const quick = A.quickPlacesFor("visiting", [wp("m", "Main Entrance", "exit"), wp("k", "Kangaroo Ward", "ward"), wp("l", "The Lagoon", "canteen")], ["Main Entrance"], 8, "X", ["k", "l"]).map((w) => w.name)
  check("the places people go to lead the quick buttons", quick[0] === "Kangaroo Ward" && quick[1] === "The Lagoon" && quick.includes("Main Entrance"), quick)

  const ctx = {
    waypoints: [wp("ds", "Delivery Stores"), wp("sem", "Seminar Room 4"), wp("ward", "Elephant Ward", "ward"), wp("rec", "Main Reception", "reception")],
    misses: [{ query: "delivery stores", count: 4, lastSeen: Date.now() }],
    picks: new Map([["sem", { visitor: 0, staff: 8 }], ["ward", { visitor: 0, staff: 12 }], ["rec", { visitor: 0, staff: 9 }]]),
  }
  const out = L.aggregate("v", [], ctx).suggestions
  const open = out.find((x) => x.kind === "open-place")
  check("visitors searching for a hidden place suggests opening it", open?.waypointId === "ds", out.map((x) => x.kind))
  const staff = out.filter((x) => x.kind === "staff-place").map((x) => x.waypointId)
  check("a place only staff go to suggests staff only", staff.includes("sem"), staff)
  check("never for wards or reception", !staff.includes("ward") && !staff.includes("rec"))
  const again = L.aggregate("v", [], { ...ctx, decided: new Set(["open-place:ds", "staff-place:sem"]) }).suggestions
  check("not suggested again once decided", !again.some((x) => x.kind === "open-place" || x.kind === "staff-place"))
}

report()
