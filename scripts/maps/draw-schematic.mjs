#!/usr/bin/env node
// Draw the floors a hospital publishes no plan of, from what its directory
// says is on them, for scripts/maps/curated-sheet.mjs to build like any other
// floor picture.
//
// A curated config's floor with a `schematic` block gets an SVG drawn in the
// config's reference pixels: the building outlines it names, its indoor routes
// as corridors, its lifts and stairs as icons, its doors as door signs and every other place on it as a
// labelled block, where the config puts them. Pins, routes and picture come
// from the same numbers, so they cannot drift apart. The picture says what it
// is: what is on the floor, not where on it.
//
//   "schematic": {
//     "out": "data/curated/<slug>/floor-7.svg",
//     "title": "Floor 7", "subtitle": "Tower",
//     "outlines": [{ "name": "Tower", "points": [[x, y], ...] }],
//     "note": "..."
//   }
//
// The floor's source is then { "image": <out>, "clear": { "color": "#ffffff", "tol": 2 } }:
// the white page is made see-through, so the drawing lies over the map.
//
// Run: node scripts/maps/draw-schematic.mjs data/curated/<slug>.json
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const FONT = "Liberation Sans, DejaVu Sans, Arial, sans-serif"

// Words onto lines of at most `max` characters.
export function wrap(text, max) {
  const lines = []
  let line = ""
  for (const word of String(text).split(/\s+/)) {
    if (line && (line + " " + word).length > max) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) lines.push(line)
  return lines
}

function liftIcon([x, y]) {
  return `<rect x="${x - 23}" y="${y - 23}" width="46" height="46" rx="5" fill="#0b6fb8"/>` +
    `<path d="M${x - 9} ${y + 12} V${y - 10} M${x - 15} ${y - 4} L${x - 9} ${y - 12} L${x - 3} ${y - 4} M${x + 9} ${y - 12} V${y + 10} M${x + 3} ${y + 4} L${x + 9} ${y + 12} L${x + 15} ${y + 4}" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
}

function stairsIcon([x, y]) {
  return `<rect x="${x - 23}" y="${y - 23}" width="46" height="46" rx="5" fill="#0b6fb8"/>` +
    `<path d="M${x - 15} ${y + 13} H${x - 7} V${y + 5} H${x + 1} V${y - 3} H${x + 9} V${y - 11} H${x + 15}" stroke="#fff" stroke-width="3.5" fill="none" stroke-linejoin="round"/>`
}

// A way in: a green door with an arrow pointing in, as hospital signs draw it.
function doorIcon([x, y]) {
  return `<rect x="${x - 21}" y="${y - 21}" width="42" height="42" rx="5" fill="#00703c"/>` +
    `<path d="M${x - 2} ${y - 12} H${x + 11} V${y + 12} H${x - 2} M${x - 13} ${y} H${x + 4} M${x - 2} ${y - 6} L${x + 4} ${y} L${x - 2} ${y + 6}" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
}

function label(x, y, text, { size = 22, weight = "normal", anchor = "start", color = "#1e293b", halo = "#ffffff" } = {}) {
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${color}" stroke="${halo}" stroke-width="5" paint-order="stroke" stroke-linejoin="round">${esc(text)}</text>`
}

function block(p) {
  const lines = wrap(p.name, 20)
  const w = Math.max(160, Math.min(300, Math.max(...lines.map((l) => l.length)) * 13 + 34))
  const h = lines.length * 30 + 24
  const [x, y] = p.px
  let s = `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="6" fill="${p.access === "staff" ? "#64748b" : "#0e5a6e"}"/>`
  lines.forEach((l, i) => {
    s += `<text x="${x}" y="${y - h / 2 + 34 + i * 30}" font-family="${FONT}" font-size="24" font-weight="bold" text-anchor="middle" fill="#ffffff">${esc(l)}</text>`
  })
  return s
}

export function drawSchematic(c, f) {
  const sc = f.schematic
  const W = c.reference.width, H = c.reference.height
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
  for (const o of sc.outlines ?? []) {
    s += `<polygon points="${o.points.map((p) => p.join(",")).join(" ")}" fill="#c9ccd1" stroke="#8b929b" stroke-width="5" stroke-linejoin="round"/>`
  }
  for (const p of f.network?.paths ?? []) {
    if (p.kind !== "indoor") continue
    s += `<polyline points="${p.px.map((q) => q.join(",")).join(" ")}" fill="none" stroke="#f3f0e8" stroke-width="26" stroke-linecap="square" stroke-linejoin="miter"/>`
  }
  for (const o of sc.outlines ?? []) {
    const xs = o.points.map((p) => p[0]), ys = o.points.map((p) => p[1])
    if (o.name) s += label(Math.min(...xs) + 24, Math.min(...ys) + 46, o.name.toUpperCase(), { size: 30, weight: "bold", color: "#475569", halo: "#c9ccd1" })
  }
  const here = c.places.filter((p) => (p.floor ?? c.floors[0].id) === f.id)
  for (const p of here) {
    if (p.type === "lift") {
      s += liftIcon(p.px) + label(p.px[0] + 30, p.px[1] + 8, p.short ?? p.name, { size: 18 })
    } else if (p.type === "stairs") {
      s += stairsIcon(p.px) + label(p.px[0] + 30, p.px[1] + 8, p.short ?? p.name, { size: 18 })
    } else if (p.type === "exit") {
      s += doorIcon(p.px) + label(p.px[0] + 30, p.px[1] + 8, p.short ?? p.name, { size: 20, weight: "bold" })
    } else {
      s += block(p)
    }
  }
  if (sc.title) s += label(110, 230, sc.title, { size: 64, weight: "bold" })
  if (sc.subtitle) s += label(112, 270, sc.subtitle, { size: 26 })
  if (sc.note) wrap(sc.note, 60).forEach((l, i) => (s += label(112, H - 150 + i * 28, l, { size: 20, color: "#334155" })))
  return s + "</svg>\n"
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const path = process.argv[2]
  if (!path) {
    console.error("usage: node scripts/maps/draw-schematic.mjs data/curated/<slug>.json")
    process.exit(1)
  }
  const c = JSON.parse(readFileSync(path, "utf8"))
  let n = 0
  for (const f of c.floors ?? []) {
    if (!f.schematic) continue
    const out = join(ROOT, f.schematic.out)
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, drawSchematic(c, f))
    n++
  }
  console.log(`${c.slug}: drew ${n} floor(s)`)
}
