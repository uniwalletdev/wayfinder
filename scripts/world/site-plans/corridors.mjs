// Walking paths for the maps built from hospitals' own PDFs.
//
// build.mjs writes each map as a venue (public/world/venues/<id>.json) with its
// floor plans as vector SVG (public/floorplans/osm/<id>/<plan>.svg) and no
// corridor network, so the app's directions draw a straight line through the
// walls. This runs the same extraction the NHS maps use
// (scripts/maps/lib/corridor-extract.mjs: walls -> occupancy grid -> medial
// axis) on every floor, and writes what passes its quality gate into the
// venue's `trails`, which routing follows. A floor that fails the gate gets
// nothing: a wrong network sends people through walls with confidence, an
// absent one draws a dashed line and says to follow the signs.
//
// Each venue is worked in a child process with its own memory and time limit,
// so one enormous or malformed drawing costs that venue, not the run.
//
// NOT PART OF THE PIPELINE, AND REPORT-ONLY BY DEFAULT. Tried on 25 of the NHS
// sheets (November 2026), the extraction is not trustworthy on published
// hospital maps: on most it finds a network in dozens of unconnected pieces,
// and on the two that passed every gate, the "network" it kept was mostly the
// rows of the department index table beside the plan, while the real corridors
// (drawn as white channels) got no line at all. Run it with --debug and look at
// every drawing before ever passing --write.
//
//   node scripts/world/site-plans/corridors.mjs --debug corridor-check
//        (report, and draw each network in red over its plan for checking by eye)
//   node scripts/world/site-plans/corridors.mjs --only osm-us-r12120734 --debug corridor-check
//   node scripts/world/site-plans/corridors.mjs --write          # save into the venue files
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { join, resolve } from "node:path"

const VENUES = "public/world/venues"
const PLANS = "public/floorplans/osm"
const PER_VENUE_MS = 4 * 60 * 1000
const HEAP_MB = 2048
// Above this a drawing is a degenerate rasterisation (build.mjs refuses 5 MB);
// below it but still large, extraction is slow and rarely a clean plan.
const MAX_SVG_BYTES = 3 * 1024 * 1024
// Routing joins two paths that come within this many metres (routing.ts
// TRAIL_STITCH_M), so pieces closer than that count as connected.
const STITCH_M = 6
// The extraction often finds a network in pieces: stubs inside departments and
// no line along the main corridor, which some drawings fill like a wall. Pieces
// that do not join up give no useful route, so a floor only keeps its paths
// when one connected part holds at least this share of them, and only that part
// is kept.
const MIN_CONNECTED_SHARE = 0.6

// The largest group of paths that join up (within STITCH_M), and its share of
// the floor's total path length.
function largestConnected(lines) {
  const M = 111320
  const lat0 = lines[0]?.[0]?.lat ?? 0
  const kx = M * Math.cos((lat0 * Math.PI) / 180)
  const dist = (a, b) => Math.hypot((a.lat - b.lat) * M, (a.lng - b.lng) * kx)
  const length = (l) => l.slice(1).reduce((s, p, i) => s + dist(l[i], p), 0)
  const parent = lines.map((_, i) => i)
  const root = (x) => (parent[x] === x ? x : (parent[x] = root(parent[x])))
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
      if (root(i) === root(j)) continue
      if (lines[i].some((a) => lines[j].some((b) => dist(a, b) < STITCH_M))) parent[root(i)] = root(j)
    }
  const total = lines.reduce((s, l) => s + length(l), 0)
  const byRoot = new Map()
  lines.forEach((l, i) => {
    const r = root(i)
    const g = byRoot.get(r) ?? { lines: [], m: 0 }
    g.lines.push(l)
    g.m += length(l)
    byRoot.set(r, g)
  })
  const best = [...byRoot.entries()].sort((a, b) => b[1].m - a[1].m)[0]
  if (!best) return { lines: [], keep: new Set(), share: 0, pieces: 0, metres: 0 }
  const keep = new Set(lines.map((_, i) => i).filter((i) => root(i) === best[0]))
  return { lines: best[1].lines, keep, share: total ? best[1].m / total : 0, pieces: byRoot.size, metres: Math.round(best[1].m) }
}

const args = process.argv.slice(2)
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null)
const DRY = !args.includes("--write")
const debugDir = opt("--debug") ? resolve(opt("--debug")) : null

// ---- child: one venue -------------------------------------------------------

async function one(id) {
  const { extractFloor, toCoords, spanMetres, debugSvg } = await import("../../maps/lib/corridor-extract.mjs")
  const path = join(VENUES, `${id}.json`)
  const venue = JSON.parse(readFileSync(path, "utf8"))
  const trails = []
  const notes = []
  for (const plan of venue.floorPlans ?? []) {
    const svg = join(PLANS, id, `${plan.id}.svg`)
    if (!existsSync(svg)) { notes.push(`${plan.id}: no drawing`); continue }
    if (readFileSync(svg).length > MAX_SVG_BYTES) { notes.push(`${plan.id}: drawing too large`); continue }
    let res
    try {
      res = extractFloor(svg, spanMetres(plan.bounds))
    } catch (err) {
      notes.push(`${plan.id}: ${String(err.message || err).slice(0, 80)}`)
      continue
    }
    if (res.reason) { notes.push(`${plan.id}: ${res.reason}`); continue }
    if (!res.lines.length) { notes.push(`${plan.id}: nothing of corridor width`); continue }
    const net = largestConnected(toCoords(res.lines, res.grid, plan.bounds))
    const passed = !res.fail.length && net.share >= MIN_CONNECTED_SHARE
    if (debugDir) {
      // Red: the paths the venue gets. Rejected floors are drawn with
      // everything found, so the reason can be seen.
      mkdirSync(debugDir, { recursive: true })
      const drawn = passed ? res.lines.filter((_, i) => net.keep.has(i)) : res.lines
      writeFileSync(join(debugDir, `${id}-${plan.id}${passed ? "" : "-rejected"}.svg`), debugSvg(svg, drawn, res.grid))
    }
    if (res.fail.length) { notes.push(`${plan.id}: rejected (${res.fail[0]})`); continue }
    if (net.share < MIN_CONNECTED_SHARE) {
      notes.push(`${plan.id}: rejected (network in ${net.pieces} pieces; the largest joined-up part is only ${Math.round(net.share * 100)}%)`)
      continue
    }
    net.lines.forEach((points, i) => {
      trails.push({ id: `c-${plan.id}-${i + 1}`, floor: plan.floor, points })
    })
    notes.push(`${plan.id}: ${net.lines.length} joined-up paths, ${net.metres} m (${Math.round(net.share * 100)}% of what was found)`)
  }
  if (trails.length) venue.trails = trails
  else delete venue.trails
  if (!DRY) writeFileSync(path, JSON.stringify(venue) + "\n")
  console.log(JSON.stringify({ id, name: venue.name, floors: new Set(trails.map((t) => t.floor)).size, plans: (venue.floorPlans ?? []).length, notes }))
}

// ---- parent: every venue, each in its own process ---------------------------

function all() {
  if (!existsSync(VENUES)) {
    console.error(`${VENUES} does not exist. Run node scripts/world/site-plans/build.mjs first.`)
    process.exit(1)
  }
  const only = (opt("--only") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  const ids = readdirSync(VENUES).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5))
    .filter((id) => !only.length || only.includes(id)).sort()
  const self = fileURLToPath(import.meta.url)
  let withPaths = 0
  let failed = 0
  ids.forEach((id, i) => {
    const r = spawnSync(process.execPath, [`--max-old-space-size=${HEAP_MB}`, self, "--one", id, ...args], {
      encoding: "utf8",
      timeout: PER_VENUE_MS,
      maxBuffer: 16 * 1024 * 1024,
    })
    const line = (r.stdout ?? "").trim().split("\n").filter((l) => l.startsWith("{")).pop()
    if (r.status !== 0 || !line) {
      failed++
      const why = r.error?.code === "ETIMEDOUT" ? "took too long" : r.signal ? `stopped (${r.signal}, likely out of memory)` : "failed"
      console.log(`[${i + 1}/${ids.length}] ${id}: ${why}, left without paths`)
      return
    }
    const res = JSON.parse(line)
    if (res.floors) withPaths++
    console.log(`[${i + 1}/${ids.length}] ${res.name}: ${res.floors ? `walking paths on ${res.floors} of ${res.plans} floor(s)` : "no paths"} — ${res.notes.join("; ")}`)
  })
  console.log(`\nDone: ${withPaths} of ${ids.length} map(s) ${DRY ? "would get" : "now have"} walking paths${failed ? `; ${failed} could not be worked` : ""}${DRY ? " (report only: nothing written; --write saves)" : ""}.`)
  if (debugDir) console.log(`Drawings with the paths in red: ${debugDir}`)
}

if (args.includes("--one")) await one(opt("--one"))
else all()
