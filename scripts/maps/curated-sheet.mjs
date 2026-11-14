#!/usr/bin/env node
// Build a venue from a hospital's own map with its content curated by hand.
//
// The NHS pipeline (generate-all.mjs, build-venues.mjs) turns every label on a
// sheet into a pin. On a well-drawn campus map that is the wrong answer: street
// names, the key ("ATM", "Escalator"), the building index and the address box
// all become destinations, and the services a visitor actually asks for
// (guest services, the pharmacies, the chapel) are on the leaflet's other page
// or are icons with no text at all. So this takes a configuration,
// data/curated/<slug>.json, listing the destinations a person read off the map
// and its leaflet, each with where it sits on the drawing, and builds:
//
//   public/floorplans/<slug>/<image>.svg   the drawing, cropped to the map's
//                                          frame, page furniture masked out
//   src/lib/venues/<slug>.ts               the venue: pins, the plan's
//                                          placement, and walking routes
//
// Walking routes come from the drawing itself: a colour that marks corridors
// (Johns Hopkins draws its Main Loop in yellow) and the colour of the streets
// are each traced to their centre-lines, and every destination is joined to
// the nearest of them. An entrance is joined to both, which is what lets a
// route come in off the street.
//
// The drawing is placed by control points (lib/curated.mjs, fitAxes). The PDF
// itself is not committed (map/ is untracked: it is the hospital's copyright),
// so this runs where the PDF is.
//
// Run: node scripts/maps/curated-sheet.mjs [data/curated/<slug>.json ...]
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { pdfPageToSvg } from "./pdf2svg.mjs"
import { readSvgGeometry } from "./lib/svg-geom.mjs"
import { fitAxes, traceFills, components, attach, lengthOf, cropAndMask, areaPx } from "./lib/curated.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const r6 = (n) => Number(n.toFixed(6))
const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
const hexToInt = (h) => parseInt(h.replace("#", ""), 16)

// A destination further than this from every route keeps no spur: joining it
// would draw a line across a block. Routing then goes straight to it.
const MAX_SPUR_M = 90
// What routing stitches and snaps with (src/lib/routing.ts): nodes this close
// are one junction, and an end this far from the network is off it.
const STITCH_M = 6
const SNAP_M = 30

async function build(configPath) {
  const c = JSON.parse(readFileSync(configPath, "utf8"))
  const refW = c.reference?.width ?? 2000

  // 1. The drawing.
  const { svg, width } = await pdfPageToSvg(join(ROOT, c.source.file), c.source.page)
  const scale = refW / width // page units -> reference pixels
  const outDir = join(ROOT, "public", "floorplans", c.slug)
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, `${c.floor.image}.svg`), cropAndMask(svg, c.frame, c.masks ?? [], scale))

  // 2. Placement.
  if (c.placement?.fit !== "axes") throw new Error(`${c.slug}: only placement.fit "axes" is supported`)
  const fit = fitAxes(c.placement.gcps)
  const mPerPx = (fit.metresPerPx.x + fit.metresPerPx.y) / 2
  const ll = ([x, y]) => {
    const p = fit.toLatLng(x, y)
    return { lat: r6(p.lat), lng: r6(p.lng) }
  }

  // 3. Routes: the corridor colour indoors, the street colour outdoors. Only
  //    pieces that join into something are kept; the rest are a roundabout's
  //    middle or a car park aisle.
  const geom = readSvgGeometry(svg)
  const trace = (fill, minPx) => {
    const { lines } = traceFills(geom.fills, hexToInt(fill), c.frame, scale)
    return components(lines).filter((g) => g.reduce((s, l) => s + lengthOf(l), 0) >= minPx).flat()
  }
  const indoor = c.network?.indoor ? trace(c.network.indoor.fill, 40 / mPerPx) : []
  const outdoor = c.network?.outdoor ? trace(c.network.outdoor.fill, 200 / mPerPx) : []

  // Routes a drawing shows without a fill (a dashed concourse, a walkway the
  // same colour as the ground), given in the configuration. Each end is joined
  // to whatever route it stops at, as a destination would be.
  const joins = []
  // Staff-only corridors the configuration draws (access: "staff"): kept apart
  // so the venue marks them, and routing leaves them out of a visitor's route.
  const staffLines = new Set()
  for (const p of c.network?.paths ?? []) {
    const net = p.kind === "indoor" ? indoor : outdoor
    const ends = [p.px[0], p.px[p.px.length - 1]]
    const line = p.px.map(([x, y]) => [x, y])
    for (const end of ends) {
      const s = attach([...indoor, ...outdoor], end, 25 / mPerPx)
      if (s && s.distancePx * mPerPx > 0.5) joins.push([s.from, end])
    }
    net.push(line)
    if (p.access === "staff") staffLines.add(line)
  }

  // 4. Destinations, each joined to its route. An entrance is the place where
  //    outside and inside meet, so it is joined to both.
  const used = new Map()
  const spurs = []
  const unjoined = []
  const waypoints = c.places.map((p) => {
    const base = slugify(p.name)
    const n = (used.get(base) ?? 0) + 1
    used.set(base, n)
    const nets = p.type === "exit" ? [indoor, outdoor] : [[...indoor, ...outdoor]]
    let joined = false
    for (const net of nets) {
      if (!net.length) continue
      // The combined list shares its line arrays with indoor/outdoor, so a node
      // attach() adds lands in the original line too.
      const s = attach(net, p.px, MAX_SPUR_M / mPerPx)
      if (!s) continue
      joined = true
      if (s.distancePx * mPerPx > 0.5) spurs.push([s.from, p.px])
    }
    if (!joined) unjoined.push(p.name)
    return { ...p, id: n === 1 ? base : `${base}-${n}` }
  })

  // 5. The venue module.
  const [fx0, fy0, fx1, fy1] = c.frame
  const nw = ll([fx0, fy0]), se = ll([fx1, fy1])
  const center = ll(c.centerPx ?? [(fx0 + fx1) / 2, (fy0 + fy1) / 2])
  const exportName = `${c.slug.toUpperCase().replace(/-/g, "_")}_VENUE`
  const L = []
  L.push('import { Venue } from "../types"')
  L.push("")
  L.push(`// ${c.name}, from ${c.source.title} (${c.source.revision}).`)
  L.push(`// Generated by scripts/maps/curated-sheet.mjs from ${configPath.replace(ROOT + "/", "")} — edit that, not this.`)
  L.push("")
  L.push(`export const ${exportName}: Venue = {`)
  L.push(`  id: "${c.id}",`)
  L.push(`  slug: "${c.slug}",`)
  L.push(`  name: "${esc(c.name)}",`)
  L.push(`  subtitle: "${esc(c.subtitle)}",`)
  L.push('  category: "hospital",')
  L.push(`  center: { lat: ${center.lat}, lng: ${center.lng} },`)
  L.push(`  defaultZoom: ${c.defaultZoom ?? 17},`)
  L.push('  visibility: "public",')
  L.push("  verified: false,")
  L.push(`  country: "${c.country}",`)
  if (c.accessibility) L.push(`  accessibility: ${JSON.stringify(c.accessibility).replace(/"(\w+)":/g, "$1: ")},`)
  L.push(`  quickAccess: [${c.quick.map((q) => `"${esc(q)}"`).join(", ")}],`)
  L.push("  floorPlans: [")
  L.push(`    { id: "${c.floor.id}", floor: ${c.floor.floor}, label: "${esc(c.floor.label)}", imageUrl: "/floorplans/${c.slug}/${c.floor.image}.svg", bounds: [[${se.lat}, ${nw.lng}], [${nw.lat}, ${se.lng}]] },`)
  L.push("  ],")
  L.push("  waypoints: [")
  for (const w of waypoints) {
    const at = ll(w.px)
    const extra = [
      w.building ? `building: "${esc(w.building)}"` : null,
      w.hours ? `hours: "${esc(w.hours)}"` : null,
      w.description ? `description: "${esc(w.description)}"` : null,
    ].filter(Boolean)
    L.push(`    { id: "${w.id}", name: "${esc(w.name)}", type: "${w.type}", coordinates: { lat: ${at.lat}, lng: ${at.lng} }, floor: ${c.floor.floor}${extra.length ? ", " + extra.join(", ") : ""} },`)
  }
  L.push("  ],")
  L.push("  trails: [")
  const trail = (prefix, lines) => lines.forEach((l, i) => {
    L.push(`    { id: "${prefix}-${i + 1}", floor: ${c.floor.floor}, points: [${l.map((p) => { const q = ll(p); return `{ lat: ${q.lat}, lng: ${q.lng} }` }).join(", ")}]${staffLines.has(l) ? ', access: "staff"' : ""} },`)
  })
  trail("indoor", indoor)
  trail("outdoor", outdoor)
  trail("spur", [...joins, ...spurs])
  L.push("  ],")
  // Staff-only and closed parts of the map, which routing keeps visitors (or,
  // closed, everyone) out of.
  const areas = c.restricted ?? []
  if (areas.length) {
    L.push("  restrictedAreas: [")
    areas.forEach((a, i) => {
      if (a.kind !== "staff" && a.kind !== "closed") throw new Error(`${c.slug}: restricted[${i}] kind must be "staff" or "closed"`)
      const poly = areaPx(a).map((p) => { const q = ll(p); return `{ lat: ${q.lat}, lng: ${q.lng} }` }).join(", ")
      L.push(`    { id: "${a.id ?? `area-${i + 1}`}", floor: ${c.floor.floor}, kind: "${a.kind}", ${a.label ? `label: "${esc(a.label)}", ` : ""}polygon: [${poly}], source: "map" },`)
    })
    L.push("  ],")
  }
  L.push("}")
  L.push("")
  writeFileSync(join(ROOT, "src", "lib", "venues", `${c.slug}.ts`), L.join("\n"))

  // 6. The report: what a reviewer needs to trust it.
  const all = [...indoor, ...outdoor, ...joins, ...spurs]
  const pieces = components(all, STITCH_M / mPerPx)
  const nodes = all.flat()
  const offNetwork = waypoints.filter((w) => !nodes.some((n) => Math.hypot(n[0] - w.px[0], n[1] - w.px[1]) * mPerPx <= SNAP_M)).map((w) => w.name)
  console.log(`${c.slug}: ${waypoints.length} places, ${indoor.length} indoor + ${outdoor.length} outdoor route lines, ${spurs.length} spurs, ${(c.restricted ?? []).length} restricted area(s), ${staffLines.size} staff path(s)`)
  console.log(`  placement: ${c.placement.gcps.length} control points, RMS ${fit.rmsM.toFixed(1)} m; ` +
    `${fit.metresPerPx.x.toFixed(3)} m/px across, ${fit.metresPerPx.y.toFixed(3)} m/px down`)
  for (const r of fit.residuals) console.log(`    ${r.metres.toFixed(1)} m  ${r.note ?? ""}`)
  console.log(`  network: ${pieces.length} connected piece(s) at ${STITCH_M} m` + (pieces.length > 1 ? ` (largest ${Math.round(pieces[0].reduce((s, l) => s + lengthOf(l), 0) * mPerPx)} m; the rest ${pieces.slice(1).map((g) => Math.round(g.reduce((s, l) => s + lengthOf(l), 0) * mPerPx) + " m").join(", ")})` : ""))
  if (unjoined.length) console.log(`  not joined to a route (more than ${MAX_SPUR_M} m from one): ${unjoined.join("; ")}`)
  if (offNetwork.length) console.log(`  more than ${SNAP_M} m from a route node: ${offNetwork.join("; ")}`)
  return { slug: c.slug, places: waypoints.length, pieces: pieces.length, offNetwork }
}

const args = process.argv.slice(2)
const configs = args.length ? args : readdirSync(join(ROOT, "data", "curated")).filter((f) => f.endsWith(".json")).map((f) => join(ROOT, "data", "curated", f))
for (const path of configs) await build(path.startsWith("/") ? path : join(process.cwd(), path))
