#!/usr/bin/env node
// Walks a venue's routes the way the app does (src/lib/routing.ts), to check a
// map built from a photo before anyone uses it (.claude/skills/map-photo/SKILL.md).
//
//   node scripts/maps/photo-kit/routes.mjs <venue id> <from place id> <to place id> [<from> <to> ...]
//   node scripts/maps/photo-kit/routes.mjs <venue id> --all-from <place id>
//
// Prints each route's length, floor changes and steps. "APPROX" means no
// mapped corridor joined the two: the app would draw a dashed straight line.
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("../../lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)
const SRC = new URL("../../../src/lib/", import.meta.url)
const { buildRoute } = await import(fileURLToPath(new URL("routing.ts", SRC)))
const { VENUE_LOADERS } = await import(fileURLToPath(new URL("venues/catalog-data.ts", SRC)))

const [venueId, ...rest] = process.argv.slice(2)
if (!venueId || !VENUE_LOADERS[venueId]) {
  console.error(venueId ? `No venue "${venueId}" in catalog-data.ts (run npm run -s nhs:catalog after registering it)` : "usage: routes.mjs <venue id> <from> <to> ... | --all-from <place id>")
  process.exit(1)
}
const V = await VENUE_LOADERS[venueId]()
const W = (id) => V.waypoints.find((w) => w.id === id) ?? null
const pairs = []
if (rest[0] === "--all-from") {
  for (const w of V.waypoints) if (w.id !== rest[1] && w.type !== "exit") pairs.push([rest[1], w.id])
} else for (let i = 0; i + 1 < rest.length; i += 2) pairs.push([rest[i], rest[i + 1]])
let approx = 0
for (const [a, b] of pairs) {
  const from = W(a), to = W(b)
  if (!from || !to) {
    console.log(`${a} -> ${b}: no such place (${!from ? a : b})`)
    continue
  }
  const r = buildRoute(from.coordinates, from.floor, to, V.waypoints, "walking", V.trails ?? [], "stepfree", V.floorNaming)
  if (r.approximate) approx++
  console.log(`${a} -> ${b}: ${Math.round(r.totalDistance)} m, ${r.floorChanges} floor change(s)${r.approximate ? " APPROX" : ""} | ${r.steps.map((s) => s.instruction).join(" / ")}`)
}
if (pairs.length > 1) console.log(`${pairs.length} routes, ${approx} approximate`)
