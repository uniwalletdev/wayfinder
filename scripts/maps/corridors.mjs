#!/usr/bin/env node
// Extract a walkable corridor network from a traced floor plan.
//
// This is the step that turns a picture of a hospital into somewhere you can be
// navigated through. routing.ts follows `trails` — corridor centre-lines — and
// falls back to a straight line flagged `approximate` when a floor has none.
// 71 of 72 venues have none, so 71 of 72 draw a dashed line through the walls.
//
// The traced sheets already hold what is needed. pdf2svg.mjs rebuilds the
// trust's PDF as vector geometry, so a floor arrives as a filled building mass
// with its walls drawn on top as stroked lines. Scan-convert that into an
// occupancy grid, thin the free space to its medial axis, and the result is the
// middle of every corridor — the same construction indoor-mapping tools use to
// derive a navigation mesh from CAD.
//
//   node scripts/maps/corridors.mjs --venue princess-anne-hospital --debug out/
//   node scripts/maps/corridors.mjs --all --write
//
// --write edits the venue module's `trails` field in place. Without it, nothing
// is written and the report says what would have been.

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs"
import { join, dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { extractFloor, toCoords, spanMetres, debugSvg } from "./lib/corridor-extract.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const VENUE_DIR = join(ROOT, "src", "lib", "venues")
const PUBLIC_DIR = join(ROOT, "public")
const args = process.argv.slice(2)
const flag = (n) => args.includes(n)
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null)

// --- Venue module reading (same approach as audit-venues.mjs) ---------------

function loadVenue(src) {
  const js = src
    .replace(/^\s*import\s[^\n]*\n/gm, "")
    .replace(/:\s*Venue\[\]\s*=/g, " =")
    .replace(/:\s*Venue\s*=/g, " =")
    .replace(/:\s*\[\[number,\s*number\],\s*\[number,\s*number\]\]\s*=/g, " =")
    .replace(/\bas\s+const\b/g, "")
    .replace(/\bas\s+"[^"]*"/g, "")
    .replace(/^\s*export\s+const\s+/gm, "const ")
  const names = [...src.matchAll(/^export const (\w+)\s*:\s*Venue\s*=/gm)].map((m) => m[1])
  if (!names.length) return null
  return new Function(`${js}\nreturn ${names[0]}`)()
}

// --- Writing trails back into the venue module ------------------------------

function renderTrails(perFloor) {
  const out = ["  trails: ["]
  for (const { floor, coords } of perFloor) {
    coords.forEach((line, i) => {
      const pts = line.map((c) => `{ lat: ${c.lat}, lng: ${c.lng} }`).join(", ")
      out.push(`    { id: "c${floor}-${i + 1}", floor: ${floor}, points: [${pts}] },`)
    })
  }
  out.push("  ],")
  return out.join("\n")
}

function writeTrails(path, block) {
  let src = readFileSync(path, "utf8")
  if (/^ {2}trails: \[/m.test(src)) {
    src = src.replace(/^ {2}trails: \[[\s\S]*?^ {2}\],$/m, block)
  } else {
    // Before `waypoints:` — the field order the hand-built venues use.
    src = src.replace(/^ {2}waypoints: \[/m, `${block}\n  waypoints: [`)
  }
  writeFileSync(path, src)
}

// --- Main ------------------------------------------------------------------

// resolve, not join: an absolute --debug path must be written where it says,
// not appended to the repo root.
const debugDir = opt("--debug") ? resolve(ROOT, opt("--debug")) : null
if (debugDir) mkdirSync(debugDir, { recursive: true })

const only = opt("--venue")
const registry = readFileSync(join(VENUE_DIR, "index.ts"), "utf8") + readFileSync(join(VENUE_DIR, "generated-sheets.ts"), "utf8")
const shipped = new Set([...registry.matchAll(/from "\.\/([a-z0-9-]+)"/g)].map((m) => m[1]))
const files = readdirSync(VENUE_DIR)
  .filter((f) => f.endsWith(".ts") && shipped.has(f.replace(/\.ts$/, "")))
  .filter((f) => !only || f === `${only}.ts`)

if (!files.length) {
  console.error(only ? `no shipped venue module for "${only}"` : "no venue modules found")
  process.exit(1)
}

const report = []
for (const file of files) {
  const path = join(VENUE_DIR, file)
  let venue
  try {
    venue = loadVenue(readFileSync(path, "utf8"))
  } catch {
    continue
  }
  if (!venue?.floorPlans?.length) continue

  const perFloor = []
  const notes = []
  for (const plan of venue.floorPlans) {
    const img = join(PUBLIC_DIR, plan.imageUrl.replace(/^\//, ""))
    if (!existsSync(img) || !img.endsWith(".svg")) {
      notes.push(`${plan.label}: ${img.endsWith(".svg") ? "missing" : "raster plan"}`)
      continue
    }
    const spanM = spanMetres(plan.bounds)
    let res
    try {
      res = extractFloor(img, spanM)
    } catch (err) {
      notes.push(`${plan.label}: ${err.message}`)
      continue
    }
    if (res.reason) {
      notes.push(`${plan.label}: ${res.reason}`)
      continue
    }
    if (!res.lines.length) {
      notes.push(`${plan.label}: REJECTED — nothing survived the width and length gates`)
      continue
    }
    const summary =
      `${res.stats.lines} lines, ${res.stats.totalM} m, median width ${res.stats.medianWidthM} m, ` +
      `${res.stats.m2PerCorridorM} m²/m, ${res.stats.nodes} nodes`
    if (res.fail.length) {
      notes.push(`${plan.label}: REJECTED — ${res.fail.join("; ")} (${summary})`)
      // Still render the debug overlay for a rejected floor: seeing why it was
      // rejected is the point of the overlay.
      if (debugDir) {
        writeFileSync(join(debugDir, `${venue.slug}-f${plan.floor}-rejected.svg`), debugSvg(img, res.lines, res.grid))
      }
      continue
    }
    perFloor.push({ floor: plan.floor, coords: toCoords(res.lines, res.grid, plan.bounds), stats: res.stats })
    notes.push(`${plan.label}: ${summary}`)
    if (debugDir) {
      const out = join(debugDir, `${venue.slug}-f${plan.floor}.svg`)
      writeFileSync(out, debugSvg(img, res.lines, res.grid))
    }
  }

  if (perFloor.length && flag("--write")) writeTrails(path, renderTrails(perFloor))
  report.push({ venue: venue.name, slug: venue.slug, floors: perFloor.length, notes })
}

for (const r of report) {
  console.log(`\n${r.venue} (${r.slug})`)
  for (const n of r.notes) console.log(`  ${n}`)
}
const withNetwork = report.filter((r) => r.floors > 0).length
console.log(
  `\n${withNetwork}/${report.length} venues produced a corridor network` +
    (flag("--write") ? " (written)" : " (dry run — pass --write to save)")
)
