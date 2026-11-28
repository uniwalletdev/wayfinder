// Move a map the pipeline gave to the wrong hospital onto the hospital it
// actually shows.
//
// The pipeline sometimes files a sister hospital's PDF under another hospital
// of the same group (AMEOS Fehmarn got AMEOS Hildesheim's site plan). Those
// maps are good, just misfiled. data/world/reassign-maps.json lists each one:
// the venue it was built as, and words of the name of the hospital it really
// shows ("to"), with a town ("city") or words to rule out ("not") when several
// hospitals share the name. This finds that
// hospital in data/world/hospitals/<CC>.json, and moves the map file there:
// new id and name, every coordinate shifted from the wrong hospital's position
// to the right one's (the pipeline centres a plan on its hospital's point), and
// the plan images copied across. The misfiled venue is removed, so it is never
// offered for the wrong hospital again.
//
// Report-only by default. A name that matches no hospital, or more than one,
// is reported and skipped; so is a hospital that already has a map file of its
// own here. A map moved on an earlier run is moved again when a rebuild has
// re-created the misfiled copy, so running this after every build is safe.
// Nothing is published: publish-site-plans.mjs adds the moved maps afterwards,
// and only where the app has no map for that hospital.
//
//   node scripts/world/site-plans/reassign.mjs           # report
//   node scripts/world/site-plans/reassign.mjs --apply   # move the files
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync, rmSync } from "node:fs"

const APPLY = process.argv.includes("--apply")
const LIST = "data/world/reassign-maps.json"
const VENUES = "public/world/venues"
const PLANS = "public/floorplans/osm"
const HOSPITALS = "data/world/hospitals"

const fold = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[’']/g, "")
const words = (s) => fold(s).split(/[^a-z0-9]+/).filter(Boolean)
const r6 = (n) => Number(n.toFixed(6))

if (!existsSync(LIST)) {
  console.error(`${LIST} not found.`)
  process.exit(1)
}
const moves = JSON.parse(readFileSync(LIST, "utf8")).moves ?? []
const lists = new Map()
function hospitalsOf(cc) {
  if (!lists.has(cc)) {
    const f = `${HOSPITALS}/${cc}.json`
    lists.set(cc, existsSync(f) ? JSON.parse(readFileSync(f, "utf8")).hospitals ?? [] : null)
  }
  return lists.get(cc)
}

const moved = []
let skipped = 0
for (const m of moves) {
  const from = m.from
  const cc = /^osm-([a-z]{2})-/.exec(from)?.[1]?.toUpperCase()
  const label = `${from} (${m.was ?? "?"}) -> "${m.to}"${m.city ? ` in ${m.city}` : ""}`
  const skip = (why) => { skipped++; console.log(`  skip  ${label}: ${why}`) }
  if (!cc) { skip("not a venue id"); continue }
  const venuePath = `${VENUES}/${from}.json`
  if (!existsSync(venuePath)) { skip("no such map file here (already moved, or not built on this computer)"); continue }
  const list = hospitalsOf(cc)
  if (!list) { skip(`no hospital list for ${cc}`); continue }

  const want = words(m.to)
  const not = (m.not ?? []).map(fold)
  let found = list.filter((h) => {
    const n = words(h.name).join(" ")
    return want.every((w) => n.includes(w)) && !not.some((w) => n.includes(w))
  })
  if (m.city) {
    // The town is often missing from OpenStreetMap: match it in the city or the
    // name, and failing that, among the hospitals with no town recorded.
    const c = fold(m.city)
    const inTown = found.filter((h) => fold(h.city).includes(c) || fold(h.name).includes(c))
    found = inTown.length ? inTown : found.filter((h) => !h.city)
  }
  if (!found.length) { skip("no hospital of that name in the list"); continue }
  if (found.length > 1) {
    skip(`${found.length} hospitals match: ${found.slice(0, 5).map((h) => `${h.name}${h.city ? ` (${h.city})` : ""}`).join("; ")}`)
    continue
  }
  const target = found[0]
  const to = `osm-${cc.toLowerCase()}-${String(target.id).replace(/^osm-/, "")}`
  if (to === from) { skip("that is the hospital it is already filed under"); continue }
  if (existsSync(`${VENUES}/${to}.json`)) {
    // Moved on an earlier run, and a rebuild has since re-created the
    // misfiled copy: move it again over the earlier move (same map, fresh
    // build). A map the right hospital has of its own is never overwritten.
    let prior = null
    try { prior = JSON.parse(readFileSync(`${VENUES}/${to}.json`, "utf8")).reassignedFrom } catch {}
    if (prior !== from) { skip(`${target.name} already has its own map file`); continue }
  }

  const venue = JSON.parse(readFileSync(venuePath, "utf8"))
  const c0 = venue.center ?? { lat: 0, lng: 0 }
  const dLat = target.lat - c0.lat
  const dLng = target.lng - c0.lng
  const shift = (p) => ({ ...p, lat: r6(p.lat + dLat), lng: r6(p.lng + dLng) })
  const next = {
    ...venue,
    id: to,
    name: target.name,
    center: { lat: r6(target.lat), lng: r6(target.lng) },
    waypoints: (venue.waypoints ?? []).map((w) => (w.coordinates ? { ...w, coordinates: shift(w.coordinates) } : w)),
    floorPlans: (venue.floorPlans ?? []).map((p) => ({
      ...p,
      imageUrl: String(p.imageUrl ?? "").replace(`/osm/${from}/`, `/osm/${to}/`),
      bounds: p.bounds?.map(([lat, lng]) => [r6(lat + dLat), r6(lng + dLng)]),
    })),
    reassignedFrom: from,
  }
  const km = Math.round(Math.hypot(dLat * 111, dLng * 111 * Math.cos((target.lat * Math.PI) / 180)))
  console.log(`  move  ${label}\n        -> ${to} ${target.name}${target.city ? ` (${target.city})` : ""}, ${km} km away, ${next.waypoints.length} places`)
  if (APPLY) {
    rmSync(`${PLANS}/${to}`, { recursive: true, force: true })
    mkdirSync(`${PLANS}/${to}`, { recursive: true })
    for (const f of existsSync(`${PLANS}/${from}`) ? readdirSync(`${PLANS}/${from}`) : []) copyFileSync(`${PLANS}/${from}/${f}`, `${PLANS}/${to}/${f}`)
    writeFileSync(`${VENUES}/${to}.json`, JSON.stringify(next) + "\n")
    rmSync(venuePath, { force: true })
    rmSync(`${PLANS}/${from}`, { recursive: true, force: true })
  }
  moved.push(to)
}

console.log(`\n${moved.length} map(s) ${APPLY ? "moved" : "would move"}, ${skipped} skipped.`)
if (!APPLY) console.log("Nothing changed. Run again with --apply to move them.")
else if (moved.length) {
  console.log("Next, preview adding them (only hospitals with no map in the app get one):")
  console.log(`  node scripts/world/publish-site-plans.mjs --only ${moved.join(",")}`)
}
