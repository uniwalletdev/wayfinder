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
// For a site drawn small against its reference pixels: "scale" shrinks the
// icons, outline names and corridors; "list": true draws each place as a pin
// with its name beside it instead of a block (many on a small wing);
// "titleAt" and "noteAt" move the title and the note into the frame. An
// outline can have its own "fill", "stroke" and "labelAt" (the colours a
// hospital's signs give its wings).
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

function liftIcon([x, y], k = 1) {
  return `<g transform="translate(${x} ${y}) scale(${k})"><rect x="-23" y="-23" width="46" height="46" rx="5" fill="#0b6fb8"/>` +
    `<path d="M-9 12 V-10 M-15 -4 L-9 -12 L-3 -4 M9 -12 V10 M3 4 L9 12 L15 4" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`
}

function stairsIcon([x, y], k = 1) {
  return `<g transform="translate(${x} ${y}) scale(${k})"><rect x="-23" y="-23" width="46" height="46" rx="5" fill="#0b6fb8"/>` +
    `<path d="M-15 13 H-7 V5 H1 V-3 H9 V-11 H15" stroke="#fff" stroke-width="3.5" fill="none" stroke-linejoin="round"/></g>`
}

// A way in: a green door with an arrow pointing in, as hospital signs draw it.
function doorIcon([x, y], k = 1) {
  return `<g transform="translate(${x} ${y}) scale(${k})"><rect x="-21" y="-21" width="42" height="42" rx="5" fill="#00703c"/>` +
    `<path d="M-2 -12 H11 V12 H-2 M-13 0 H4 M-2 -6 L4 0 L-2 6" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`
}

function label(x, y, text, { size = 22, weight = "normal", anchor = "start", color = "#1e293b", halo = "#ffffff", haloWidth = 5 } = {}) {
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${color}" stroke="${halo}" stroke-width="${haloWidth}" paint-order="stroke" stroke-linejoin="round">${esc(text)}</text>`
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

// A place as a pin with its name beside it, wrapped onto lines of `max`
// characters `step` px apart: to its right, or with "labelSide": "left" to its
// left, where places crowd, or centred "above" or "below" it, as signs set
// the names along a corridor; "labelDy" moves the name down (px; up if
// negative), "labelMax" wraps it narrower. "short" is drawn in place of the
// name (an empty one draws none: places that share a door, named once by the
// first).
function pin(p, { size = 12, step = 14, max = 24 } = {}) {
  const [x, y] = p.px
  const side = p.labelSide ?? "right"
  let s = `<circle cx="${x}" cy="${y}" r="${size * 0.42}" fill="${p.access === "staff" ? "#64748b" : "#0e5a6e"}" stroke="#ffffff" stroke-width="${size * 0.14}"/>`
  const lines = wrap(p.short ?? p.name, p.labelMax ?? max)
  const dy = p.labelDy ?? 0
  lines.forEach((l, i) => {
    const style = { size, weight: "bold", color: "#0f172a", halo: "#ffffff", haloWidth: size * 0.3 }
    if (side === "above") s += label(x, y - size * 0.7 - (lines.length - 1 - i) * step + dy, l, { ...style, anchor: "middle" })
    else if (side === "below") s += label(x, y + size * 1.4 + i * step + dy, l, { ...style, anchor: "middle" })
    else s += label(side === "left" ? x - size * 0.75 : x + size * 0.75, y + size * 0.36 + i * step + dy, l, { ...style, anchor: side === "left" ? "end" : "start" })
  })
  return s
}

export function drawSchematic(c, f) {
  const sc = f.schematic
  const W = c.reference.width, H = c.reference.height
  const k = sc.scale ?? 1
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
  for (const o of sc.outlines ?? []) {
    s += `<polygon points="${o.points.map((p) => p.join(",")).join(" ")}" fill="${o.fill ?? "#c9ccd1"}" stroke="${o.stroke ?? "#8b929b"}" stroke-width="${5 * k}" stroke-linejoin="round"/>`
  }
  for (const p of f.network?.paths ?? []) {
    if (p.kind !== "indoor") continue
    s += `<polyline points="${p.px.map((q) => q.join(",")).join(" ")}" fill="none" stroke="#f3f0e8" stroke-width="${26 * k}" stroke-linecap="square" stroke-linejoin="miter"/>`
  }
  for (const o of sc.outlines ?? []) {
    const xs = o.points.map((p) => p[0]), ys = o.points.map((p) => p[1])
    const [lx, ly] = o.labelAt ?? [Math.min(...xs) + 24 * k, Math.min(...ys) + 46 * k]
    if (o.name) s += label(lx, ly, o.name.toUpperCase(), { size: 30 * k, weight: "bold", color: o.stroke ?? "#475569", halo: o.fill ?? "#c9ccd1", haloWidth: 5 * k })
  }
  const here = c.places.filter((p) => (p.floor ?? c.floors[0].id) === f.id)
  const iconLabel = (p, size, weight = "normal") => {
    const left = p.labelSide === "left"
    return label(p.px[0] + (left ? -30 : 30) * k, p.px[1] + 8 * k + (p.labelDy ?? 0), p.short ?? p.name, { size: size * Math.max(k, 0.6), weight, haloWidth: 5 * k, anchor: left ? "end" : "start" })
  }
  for (const p of here) {
    if (p.type === "lift") {
      s += liftIcon(p.px, k) + iconLabel(p, 18)
    } else if (p.type === "stairs") {
      s += stairsIcon(p.px, k) + iconLabel(p, 18)
    } else if (p.type === "exit") {
      s += doorIcon(p.px, k) + iconLabel(p, 20, "bold")
    } else {
      s += sc.list ? pin(p, sc.list === true ? {} : sc.list) : block(p)
    }
  }
  const [tx, ty] = sc.titleAt ?? [110, 230]
  if (sc.title) s += label(tx, ty, sc.title, { size: 64, weight: "bold" })
  if (sc.subtitle) s += label(tx + 2, ty + 40, sc.subtitle, { size: 26 })
  const [nx, ny] = sc.noteAt ?? [112, H - 150]
  if (sc.note) wrap(sc.note, sc.noteWrap ?? 60).forEach((l, i) => (s += label(nx, ny + i * 28, l, { size: 20, color: "#334155" })))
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
