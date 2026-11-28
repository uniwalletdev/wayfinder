#!/usr/bin/env node
// Check every venue's named places against OpenStreetMap.
//
// The street map under each venue is drawn from OpenStreetMap, so a pin that
// disagrees with it is visibly wrong: the pin on one block, the building's own
// label on another. GOSH had four such pins — Barclay House 119 m out, the Royal
// London Hospital for Integrated Medicine 63 m — and nothing in the pipeline
// could see it, because every other audit compares the venue with itself.
//
// For each venue this fetches the named buildings, amenities and entrances
// around it from Overpass, matches them to the venue's pins by name
// (lib/osm-match.mjs), and reports how far each pin is from the outline of its
// namesake. Where three or more match it also fits a shift and turn, which says
// whether the whole plan is misplaced (and by how much: the fit is the
// correction) or only some of its pins are.
//
// Overpass is not reachable from sandboxed machines, so the network run happens
// in CI (.github/workflows/osm-check.yml) and writes data/osm-check.json. That
// file keeps the outline of every matched feature, so after editing a venue
// anyone can re-check it with --offline, no network needed.
//
// Run: node scripts/maps/osm-check.mjs [--venue <slug>] [--write] [--json]
//                                      [--offline] [--fixture <file>] [--flag-m 25]
//                                      [--budget-min N]
//   --write     save data/osm-check.json, after every venue (a network run merges
//               into it, so a run cut short keeps what it checked)
//   --budget-min  stop asking Overpass for more venues after N minutes; the
//               venues checked longest ago go first, so the next run carries on
//   --merge-from <file>  fold another report into data/osm-check.json, keeping
//               the newer check of each venue, and do nothing else. Two runs
//               on one branch each commit a report; this joins them.
//   --offline   match against the features stored in data/osm-check.json
//   --fixture   match against Overpass-shaped elements from a file: {"<slug>": {"elements": [...]}}
//
// Exit code is 0 unless the run itself fails: this reports, it does not gate.
//
// OpenStreetMap data is © OpenStreetMap contributors, ODbL 1.0.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { loadVenues } from "./lib/venue-source.mjs"
import { matchVenue, elementsFromReport, nameFilterFor } from "./lib/osm-match.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const VENUE_DIR = join(ROOT, "src", "lib", "venues")
const REPORT = join(ROOT, "data", "osm-check.json")

const argv = process.argv.slice(2)
const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null)
const ONLY = flag("--venue")
const FIXTURE = flag("--fixture")
const OFFLINE = argv.includes("--offline")
const WRITE = argv.includes("--write")
const AS_JSON = argv.includes("--json")
const FLAG_M = Number(flag("--flag-m") ?? 25)
const MERGE_FROM = flag("--merge-from")
const BUDGET_MS = flag("--budget-min") ? Number(flag("--budget-min")) * 60_000 : Infinity
const STARTED = Date.now()
// How far round a venue's plan to look. Detached buildings — GOSH's on Queen
// Square, a trust's outpatient block across the road — are why it is not zero.
const MARGIN_M = 250

function venues() {
  const out = []
  for (const file of readdirSync(VENUE_DIR).sort()) {
    if (!file.endsWith(".ts") || ["index.ts", "generated-sheets.ts", "catalog-data.ts", "catalog.ts", "core.ts", "hospital-groups-data.ts"].includes(file)) continue
    let list = []
    try {
      list = loadVenues(readFileSync(join(VENUE_DIR, file), "utf8"))
    } catch {
      continue
    }
    for (const v of list) if (v?.waypoints?.length && (!ONLY || v.slug === ONLY || v.id === ONLY)) out.push(v)
  }
  return out
}

// The area to ask Overpass about: every floor plan's bounds and every pin,
// plus a margin.
function bboxOf(venue) {
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity
  const add = (lat, lng) => { s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lng); e = Math.max(e, lng) }
  for (const p of venue.floorPlans ?? []) { add(p.bounds[0][0], p.bounds[0][1]); add(p.bounds[1][0], p.bounds[1][1]) }
  for (const wp of venue.waypoints) add(wp.coordinates.lat, wp.coordinates.lng)
  const dLat = MARGIN_M / 111320, dLng = MARGIN_M / (111320 * Math.cos((((s + n) / 2) * Math.PI) / 180))
  return [s - dLat, w - dLng, n + dLat, e + dLng].map((v) => +v.toFixed(6))
}

// Only features whose name shares a word with a pin (nameFilterFor), whatever
// they are tagged as: a hospital's building, ward, shop or car park.
function query([s, w, n, e], names) {
  return `[out:json][timeout:120];
nwr[~"^(name|official_name|alt_name|old_name|short_name|loc_name)$"~"${names}",i](${s},${w},${n},${e});
out tags geom;`
}

const pad = (v, n) => String(v).padEnd(n).slice(0, n)

function writeReport(bySlug) {
  const all = [...bySlug.values()]
  const out = {
    description:
      "Each venue's named pins compared with the OpenStreetMap feature of the same name: how far each pin is from that feature's outline, and whether the plan as a whole is off. Written by scripts/maps/osm-check.mjs. " +
      "Map data © OpenStreetMap contributors, ODbL 1.0.",
    flagM: FLAG_M,
    generatedAt: new Date().toISOString(),
    summary: Object.fromEntries(Object.entries(all.reduce((c, v) => ((c[v.verdict] = (c[v.verdict] ?? 0) + 1), c), {})).sort()),
    venues: all.sort((a, b) => a.slug.localeCompare(b.slug)),
  }
  writeFileSync(REPORT, JSON.stringify(out, null, 1) + "\n")
  return out
}

async function main() {
  const prior = existsSync(REPORT) ? JSON.parse(readFileSync(REPORT, "utf8")) : { venues: [] }
  const priorBySlug = new Map((prior.venues ?? []).map((v) => [v.slug, v]))

  if (MERGE_FROM) {
    const other = JSON.parse(readFileSync(MERGE_FROM, "utf8"))
    const when = (v) => Date.parse(v?.checkedAt ?? "") || 0
    const merged = new Map(priorBySlug)
    for (const v of other.venues ?? []) if (!merged.has(v.slug) || when(v) >= when(merged.get(v.slug))) merged.set(v.slug, v)
    const out = writeReport(merged)
    console.log(`merged ${MERGE_FROM} into data/osm-check.json (${out.venues.length} venues)`)
    return
  }
  const fixture = FIXTURE ? JSON.parse(readFileSync(FIXTURE, "utf8")) : null
  const overpass = !OFFLINE && !fixture ? (await import("../world/lib/overpass.mjs")).overpass : null

  const rows = []
  const failed = []
  const skipped = []
  // Venues never checked first, then the ones checked longest ago, so a run
  // that stops at its budget leaves the freshest answers behind, not the same
  // venues unchecked every time.
  const age = (v) => Date.parse(priorBySlug.get(v.slug)?.checkedAt ?? "") || 0
  const list = venues().sort((a, b) => age(a) - age(b))
  for (const venue of list) {
    if (!OFFLINE && !fixture && Date.now() - STARTED > BUDGET_MS) {
      skipped.push(venue.slug)
      continue
    }
    let elements
    if (fixture) elements = fixture[venue.slug]?.elements ?? fixture[venue.id]?.elements ?? []
    else if (OFFLINE) {
      if (!priorBySlug.has(venue.slug)) continue
      elements = elementsFromReport(priorBySlug.get(venue.slug))
    } else {
      const names = nameFilterFor(venue)
      // No pin with a name to look for: nothing to ask, and nothing to compare.
      if (!names) elements = []
      else try {
        // A venue Overpass cannot answer quickly is left for the next run rather
        // than allowed to hold up the rest: one try at each instance. The first
        // runs gave up after two instances twice each, and the main one was
        // answering 502 all morning while the third was never asked.
        elements = await overpass(query(bboxOf(venue), names), { timeoutMs: 90_000, retries: 0 })
      } catch (err) {
        failed.push(venue.slug)
        console.warn(`${venue.slug}: Overpass failed — ${String(err.message ?? err).slice(0, 160)}`)
        continue
      }
    }
    const result = matchVenue(venue, elements, { flagM: FLAG_M })
    rows.push({ slug: venue.slug, name: venue.name, ...result })
    if (WRITE) save(rows)
    if (!AS_JSON) {
      const flagged = result.matches.filter((m) => m.flagged)
      console.log(
        `${pad(venue.slug, 44)} ${pad(result.verdict, 10)} ${pad(`${result.matches.length}/${result.considered} matched`, 16)}` +
          (flagged.length ? ` ${flagged.length} off: ` + flagged.map((m) => `${m.name} ${Math.round(m.distanceM)} m`).join("; ") : "") +
          (result.verdict === "plan-off" ? ` — plan ${result.fit.shiftM} m out bearing ${result.fit.shiftBearing}°, turn ${result.fit.turnDeg}°` : "")
      )
    }
  }

  const counts = {}
  for (const r of rows) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1
  if (AS_JSON) console.log(JSON.stringify({ flagM: FLAG_M, venues: rows }, null, 2))
  else {
    console.log(`\n${rows.length} venue(s): ` + Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ") + (failed.length ? `; Overpass failed for ${failed.join(", ")}` : ""))
    if (OFFLINE) console.log("offline: matched against the features stored in data/osm-check.json, not a fresh fetch")
  }

  if (WRITE) {
    save(rows)
    console.log(`wrote data/osm-check.json`)
  }
  if (skipped.length) console.log(`stopped at the ${BUDGET_MS / 60_000}-minute budget; ${skipped.length} venue(s) left for the next run: ${skipped.join(", ")}`)
  if (!OFFLINE && !fixture && rows.length === 0 && failed.length) process.exit(1)

  // A network run replaces the venues it checked and keeps the rest, so a run
  // that lost some to Overpass errors, or stopped at its budget, does not throw
  // away earlier answers.
  function save(done) {
    const merged = new Map(priorBySlug)
    for (const r of done) merged.set(r.slug, { ...r, checkedAt: OFFLINE || fixture ? priorBySlug.get(r.slug)?.checkedAt ?? null : r.checkedAt ?? (r.checkedAt = new Date().toISOString()) })
    writeReport(merged)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
