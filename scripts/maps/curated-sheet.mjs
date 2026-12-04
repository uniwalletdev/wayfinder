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
// The drawing is placed by control points (lib/curated.mjs): fitAxes for a
// north-up drawing, fitAffine for one drawn turned (it is then turned north-up
// for the map). A source can also be a picture (a scan, a photo, a map image
// from a website, or a PDF page that is one), and a hospital can have several
// floors, each its own drawing: give `floors` instead of the single `floor`,
// and say each place's floor. A floor drawn to the same plan as another can
// be placed by the points they share (the lifts): a control point
// { px, same: { floor, px } } takes its position from that floor.
//
// Corridors in a picture are traced from their colour (network.indoor.raster:
// { colors, tol, within, exclude, enclosed, step, close }), the way a vector drawing's
// are from its fill; `close` fills holes that small (cells) first, such as a
// street's name printed across it.
// Streets a drawing leaves as bare page are traced from the gaps between its
// shapes (network.outdoor.gaps: true).
//
// The source files are not committed (map/ is untracked: they are the
// hospitals' copyright), so this runs where they are.
//
// Run: node scripts/maps/curated-sheet.mjs [data/curated/<slug>.json ...]
import { readFileSync, writeFileSync, mkdirSync, readdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { execFileSync } from "node:child_process"
import sharp from "sharp"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { pdfPageToSvg } from "./pdf2svg.mjs"
import { readSvgGeometry } from "./lib/svg-geom.mjs"
import { fitAxes, fitAffine, northUp, reprojectSvg, rasterLayerSvg, traceFills, traceGaps, traceMask, closeMask, clearColour, components, attach, lengthOf, cropAndMask, areaPx } from "./lib/curated.mjs"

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

// A config with one floor (the original form) as one with `floors`.
function floorsOf(c) {
  if (Array.isArray(c.floors) && c.floors.length) return c.floors
  return [{ ...c.floor, source: c.source, frame: c.frame, masks: c.masks, network: c.network, placement: c.placement, restricted: c.restricted }]
}

// The picture a raster floor is drawn on, at the reference width: an image
// file, or a PDF page rendered.
async function referencePicture(source, refW) {
  let input, density
  if (source.image) {
    input = readFileSync(join(ROOT, source.image))
    // A drawing (SVG) is rendered at the size asked for, not drawn small and
    // blown up: its own width is the reference width (scripts/maps/draw-schematic.mjs).
    const svgW = source.image.endsWith(".svg") ? Number(input.toString("utf8", 0, 400).match(/\bwidth="([\d.]+)"/)?.[1]) : 0
    if (svgW) density = (72 * refW) / svgW
  }
  else {
    const dir = mkdtempSync(join(tmpdir(), "curated-"))
    try {
      const pts = Number(execFileSync("pdfinfo", ["-f", String(source.page), "-l", String(source.page), join(ROOT, source.file)]).toString().match(/Page\s+\d+\s+size:\s+([\d.]+)/)?.[1] ?? 612)
      const dpi = Math.ceil((refW / pts) * 72)
      execFileSync("pdftoppm", ["-f", String(source.page), "-l", String(source.page), "-r", String(dpi), "-png", "-singlefile", join(ROOT, source.file), join(dir, "page")])
      input = readFileSync(join(dir, "page.png"))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const img = sharp(input, density ? { density } : {}).flatten({ background: "#ffffff" }).resize({ width: refW })
  const { data, info } = await img.clone().raw().toBuffer({ resolveWithObject: true })
  return { png: await img.png().toBuffer(), data, width: info.width, height: info.height, channels: info.channels }
}

const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

// Centre-lines of a colour in a picture: the cells of the frame (one per
// `step` px) whose colour is within `tol` of one of `colors` and that lie
// inside `within` (rects or polygons) when given, and outside `exclude`.
function traceRaster(pic, frame, spec) {
  const step = spec.step ?? 2
  const tol = spec.tol ?? 18
  const colors = (spec.colors ?? [spec.color]).map(rgbOf)
  const polys = (list) => (list ?? []).map((a) => areaPx(a))
  const inside = (pts, x, y) => {
    let c = false
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
    }
    return c
  }
  const within = polys(spec.within), exclude = polys(spec.exclude)
  const [x0, y0, x1, y1] = frame
  const w = Math.floor((x1 - x0) / step), h = Math.floor((y1 - y0) / step)
  const mask = new Uint8Array(w * h)
  for (let cy = 0; cy < h; cy++) {
    for (let cx = 0; cx < w; cx++) {
      const x = Math.round(x0 + cx * step), y = Math.round(y0 + cy * step)
      if (x >= pic.width || y >= pic.height) continue
      if (within.length && !within.some((p) => inside(p, x, y))) continue
      if (exclude.some((p) => inside(p, x, y))) continue
      const i = (y * pic.width + x) * pic.channels
      const r = pic.data[i], g = pic.data[i + 1], b = pic.data[i + 2]
      if (colors.some(([cr, cg, cb]) => Math.max(Math.abs(r - cr), Math.abs(g - cg), Math.abs(b - cb)) <= tol)) mask[cy * w + cx] = 1
    }
  }
  // `enclosed`: only what is shut inside the drawing's outlines. A floor guide
  // draws its corridors white on a white page, so whatever white reaches the
  // edge of the frame is outside the building. The flood runs through cells
  // whose four neighbours all match, so it cannot squeeze through a doorway
  // one or two cells wide.
  if (spec.enclosed) {
    const full = (i) => mask[i] && mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w]
    const out = new Uint8Array(w * h)
    const queue = []
    for (let x = 1; x < w - 1; x++) for (const y of [1, h - 2]) queue.push(y * w + x)
    for (let y = 1; y < h - 1; y++) for (const x of [1, w - 2]) queue.push(y * w + x)
    while (queue.length) {
      const i = queue.pop()
      const x = i % w, y = (i - x) / w
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1 || out[i] || !full(i)) continue
      out[i] = 1
      queue.push(i - 1, i + 1, i - w, i + w)
    }
    for (let i = 0; i < w * h; i++) {
      if (!mask[i]) continue
      const x = i % w
      if (out[i] || (x > 0 && out[i - 1]) || (x < w - 1 && out[i + 1]) || (i >= w && out[i - w]) || (i < w * (h - 1) && out[i + w]) || x === 0 || x === w - 1 || i < w || i >= w * (h - 1)) mask[i] = 0
    }
  }
  return traceMask(closeMask(mask, w, h, spec.close ?? 0), w, h, frame, step, { spurPx: spec.spurPx ?? 15, minPx: spec.minPx ?? 30 })
}

// A floor drawn at the same scale and turn as another, only placed
// differently on its page (a floor guide that crops each page to the floor's
// own outline): the other floor's placement moved by the mean offset of the
// points they share, such as the lift banks. placement: { fit: "shift",
// floor, pairs: [{ px (this floor), same (that floor), note }] }.
function fitShift(c, f, fitted) {
  const other = fitted.get(f.placement.floor)
  if (!other) throw new Error(`${c.slug}/${f.id}: shift refers to floor "${f.placement.floor}", which is not placed yet`)
  const pairs = f.placement.pairs ?? []
  if (!pairs.length) throw new Error(`${c.slug}/${f.id}: shift needs one or more pairs`)
  const dx = pairs.reduce((s, p) => s + p.same[0] - p.px[0], 0) / pairs.length
  const dy = pairs.reduce((s, p) => s + p.same[1] - p.px[1], 0) / pairs.length
  const { A, B, lat0, lng0, kx } = other.fit.matrix
  const toLatLng = (x, y) => other.fit.toLatLng(x + dx, y + dy)
  const residuals = pairs.map((p) => ({ note: p.note, metres: Math.hypot(p.px[0] + dx - p.same[0], p.px[1] + dy - p.same[1]) * other.mPerPx }))
  return {
    toLatLng,
    residuals,
    rmsM: Math.sqrt(residuals.reduce((s, r) => s + r.metres ** 2, 0) / residuals.length),
    metresPerPx: other.fit.metresPerPx,
    turnDeg: other.fit.turnDeg,
    matrix: { A: [A[0], A[1], A[2] + A[0] * dx + A[1] * dy], B: [B[0], B[1], B[2] + B[0] * dx + B[1] * dy], lat0, lng0, kx },
  }
}

async function buildFloor(c, f, refW, outDir, fitted) {
  const raster = !!(f.source.image || f.source.raster)
  const masks = f.masks ?? []

  // 1. Placement. Control points may borrow their place from a floor already
  //    placed: a lift shaft is in the same spot on every floor.
  const gcps = (f.placement.gcps ?? []).map((g) => {
    if (g.world) return g
    const other = fitted.get(g.same?.floor)
    if (!other) throw new Error(`${c.slug}/${f.id}: control point ${g.note ?? ""} refers to floor "${g.same?.floor}", which is not placed yet`)
    const p = other.fit.toLatLng(...g.same.px)
    return { ...g, world: [p.lat, p.lng] }
  })
  const kind = f.placement.fit
  if (kind === "axes" && raster) throw new Error(`${c.slug}/${f.id}: a picture is placed with "affine", "similarity" or "shift"`)
  const fit = kind === "axes" ? fitAxes(gcps)
    : kind === "affine" || kind === "similarity" ? fitAffine(gcps, { similarity: kind === "similarity" })
    : kind === "shift" ? fitShift(c, f, fitted)
    : null
  if (!fit) throw new Error(`${c.slug}/${f.id}: placement.fit must be "axes", "affine", "similarity" or "shift"`)
  const mPerPx = (fit.metresPerPx.x + fit.metresPerPx.y) / 2
  const ll = ([x, y]) => {
    const p = fit.toLatLng(x, y)
    return { lat: r6(p.lat), lng: r6(p.lng) }
  }

  // 2. The drawing, as the map layer. A north-up vector drawing is cropped as
  //    it is; anything else is turned north-up, and a picture is written as
  //    WebP.
  let file, bounds, geom = null, pic = null, scale = 1
  // source.supersample: the picture made this many times finer than the
  // reference pixels (a drawing whose lettering is small against them).
  const ss = f.source.supersample ?? 1
  const up = kind === "axes" ? null : northUp(fit, f.frame, f.placement.res ?? (ss > 1 ? mPerPx / ss : undefined))
  // A PDF used as a picture can still have its routes traced from its shapes
  // (a fill colour, the gaps between fills) when its picture is what the
  // vector reader gets wrong (patterns, spot inks), not its shapes.
  const vectorNet = raster && f.source.file && [f.network?.indoor, f.network?.outdoor].some((n) => n && !n.raster)
  if (vectorNet) {
    const { svg, width } = await pdfPageToSvg(join(ROOT, f.source.file), f.source.page)
    scale = refW / width
    geom = readSvgGeometry(svg)
  }
  if (raster) {
    if (ss > 1 && [f.network?.indoor, f.network?.outdoor].some((n) => n?.raster)) throw new Error(`${c.slug}/${f.id}: a supersampled picture cannot have its corridors traced`)
    pic = await referencePicture(f.source, refW * ss)
    const [x0, y0, x1, y1] = f.frame.map(Math.round)
    let crop = await sharp(pic.png).extract({ left: x0 * ss, top: y0 * ss, width: (x1 - x0) * ss, height: (y1 - y0) * ss }).png().toBuffer()
    // source.clear: { color, tol }: the page colour made see-through (a floor
    // drawn as a diagram on a white page).
    if (f.source.clear) {
      const { data, info } = await sharp(crop).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      const clear = clearColour(data, rgbOf(f.source.clear.color ?? "#ffffff"), f.source.clear.tol ?? 8)
      crop = await sharp(clear, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()
    }
    const svgLayer = rasterLayerSvg(`data:image/png;base64,${crop.toString("base64")}`, [x0, y0, x1, y1], masks, up)
    file = `${f.image}.webp`
    await sharp(Buffer.from(svgLayer)).webp({ quality: 82, alphaQuality: 90 }).toFile(join(outDir, file))
  } else {
    const { svg, width } = await pdfPageToSvg(join(ROOT, f.source.file), f.source.page)
    scale = refW / width // page units -> reference pixels
    geom = readSvgGeometry(svg)
    const cropped = cropAndMask(svg, f.frame, masks, scale)
    file = `${f.image}.svg`
    writeFileSync(join(outDir, file), up ? reprojectSvg(cropped, up, scale) : cropped)
  }
  if (up) bounds = [[r6(up.sw.lat), r6(up.sw.lng)], [r6(up.ne.lat), r6(up.ne.lng)]]
  else {
    const [fx0, fy0, fx1, fy1] = f.frame
    const nw = ll([fx0, fy0]), se = ll([fx1, fy1])
    bounds = [[se.lat, nw.lng], [nw.lat, se.lng]]
  }

  // 3. Routes: the corridor colour indoors, the street colour outdoors. Only
  //    pieces that join into something are kept; the rest are a roundabout's
  //    middle or a car park aisle.
  const trace = (spec, minM) => {
    const lines = spec.raster
      ? (pic ? traceRaster(pic, f.frame, spec.raster) : [])
      : spec.gaps
        ? traceGaps(geom.fills, f.frame, scale, { step: spec.step ?? 2, spurPx: spec.spurPx ?? 40, minPx: spec.minPx ?? 30 })
        : traceFills(geom.fills, hexToInt(spec.fill), f.frame, scale).lines
    return components(lines).filter((g) => g.reduce((s, l) => s + lengthOf(l), 0) >= (spec.minM ?? minM) / mPerPx).flat()
  }
  const indoor = f.network?.indoor ? trace(f.network.indoor, 40) : []
  const outdoor = f.network?.outdoor ? trace(f.network.outdoor, 200) : []

  // Routes a drawing shows without a fill (a dashed concourse, a walkway the
  // same colour as the ground), given in the configuration. Each end is joined
  // to whatever route it stops at, as a destination would be, unless the path
  // says join: false (it meets the others only where it shares a point with
  // them: parts of a floor reached by different lifts, kept apart).
  const joins = []
  // Staff-only corridors the configuration draws (access: "staff"): kept apart
  // so the venue marks them, and routing leaves them out of a visitor's route.
  const staffLines = new Set()
  for (const p of f.network?.paths ?? []) {
    const net = p.kind === "indoor" ? indoor : outdoor
    const ends = [p.px[0], p.px[p.px.length - 1]]
    const line = p.px.map(([x, y]) => [x, y])
    for (const end of p.join === false ? [] : ends) {
      const s = attach([...indoor, ...outdoor], end, 25 / mPerPx)
      if (s && s.distancePx * mPerPx > 0.5) joins.push([s.from, end])
    }
    net.push(line)
    if (p.access === "staff") staffLines.add(line)
  }
  return { f, fit, mPerPx, ll, file, bounds, indoor, outdoor, joins, spurs: [], staffLines, unjoined: [] }
}

async function build(configPath) {
  const c = JSON.parse(readFileSync(configPath, "utf8"))
  const refW = c.reference?.width ?? 2000
  const floors = floorsOf(c)
  const outDir = join(ROOT, "public", "floorplans", c.slug)
  mkdirSync(outDir, { recursive: true })

  const fitted = new Map()
  for (const f of floors) fitted.set(f.id, await buildFloor(c, f, refW, outDir, fitted))
  const first = fitted.get(floors[0].id)
  const multi = floors.length > 1

  // 4. Destinations, each joined to its floor's routes. An entrance is the
  //    place where outside and inside meet, so it is joined to both.
  const used = new Map()
  const waypoints = c.places.map((p) => {
    const fl = fitted.get(p.floor ?? floors[0].id)
    if (!fl) throw new Error(`${c.slug}: ${p.name} is on floor "${p.floor}", which the config does not have`)
    const base = slugify(p.name)
    const n = (used.get(base) ?? 0) + 1
    used.set(base, n)
    const nets = p.type === "exit" ? [fl.indoor, fl.outdoor] : [[...fl.indoor, ...fl.outdoor]]
    let joined = false
    for (const net of nets) {
      if (!net.length) continue
      // The combined list shares its line arrays with indoor/outdoor, so a node
      // attach() adds lands in the original line too.
      const s = attach(net, p.px, MAX_SPUR_M / fl.mPerPx)
      if (!s) continue
      joined = true
      if (s.distancePx * fl.mPerPx > 0.5) fl.spurs.push([s.from, p.px])
    }
    if (!joined) fl.unjoined.push(p.name)
    return { ...p, fl, id: n === 1 ? base : `${base}-${n}` }
  })

  // 5. The venue module.
  const [fx0, fy0, fx1, fy1] = floors[0].frame
  const center = first.ll(c.centerPx ?? [(fx0 + fx1) / 2, (fy0 + fy1) / 2])
  const exportName = `${c.slug.toUpperCase().replace(/-/g, "_")}_VENUE`
  const sourceLine = (c.sources ?? [c.source]).filter(Boolean).map((s) => `${s.title} (${s.revision})`).join("; ")
  const L = []
  L.push('import { Venue } from "../types"')
  L.push("")
  L.push(`// ${c.name}, from ${sourceLine}.`)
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
  if (c.illustrative) L.push("  illustrative: true,")
  L.push(`  country: "${c.country}",`)
  if (c.city) L.push(`  city: "${esc(c.city)}",`)
  if (c.postcode) L.push(`  postcode: "${esc(c.postcode)}",`)
  if (c.emergency) L.push("  emergency: true,")
  if (c.floorNaming) L.push(`  floorNaming: { ${c.floorNaming.word ? `word: "${esc(c.floorNaming.word)}", ` : ""}groundLevel: ${c.floorNaming.groundLevel}${c.floorNaming.signs ? `, signs: ${JSON.stringify(c.floorNaming.signs)}` : ""} },`)
  if (c.accessibility) L.push(`  accessibility: ${JSON.stringify(c.accessibility).replace(/"(\w+)":/g, "$1: ")},`)
  L.push(`  quickAccess: [${c.quick.map((q) => `"${esc(q)}"`).join(", ")}],`)
  L.push("  floorPlans: [")
  for (const f of floors) {
    const fl = fitted.get(f.id)
    L.push(`    { id: "${f.id}", floor: ${f.floor}, label: "${esc(f.label)}", imageUrl: "/floorplans/${c.slug}/${fl.file}", bounds: [[${fl.bounds[0][0]}, ${fl.bounds[0][1]}], [${fl.bounds[1][0]}, ${fl.bounds[1][1]}]] },`)
  }
  L.push("  ],")
  L.push("  waypoints: [")
  for (const w of waypoints) {
    const at = w.fl.ll(w.px)
    const extra = [
      w.building ? `building: "${esc(w.building)}"` : null,
      w.hours ? `hours: "${esc(w.hours)}"` : null,
      w.description ? `description: "${esc(w.description)}"` : null,
    ].filter(Boolean)
    L.push(`    { id: "${w.id}", name: "${esc(w.name)}", type: "${w.type}", coordinates: { lat: ${at.lat}, lng: ${at.lng} }, floor: ${w.fl.f.floor}${extra.length ? ", " + extra.join(", ") : ""} },`)
  }
  L.push("  ],")
  L.push("  trails: [")
  for (const f of floors) {
    const fl = fitted.get(f.id)
    const trail = (prefix, lines) => lines.forEach((l, i) => {
      L.push(`    { id: "${multi ? `${f.id}-` : ""}${prefix}-${i + 1}", floor: ${f.floor}, points: [${l.map((p) => { const q = fl.ll(p); return `{ lat: ${q.lat}, lng: ${q.lng} }` }).join(", ")}]${fl.staffLines.has(l) ? ', access: "staff"' : ""} },`)
    })
    trail("indoor", fl.indoor)
    trail("outdoor", fl.outdoor)
    trail("spur", [...fl.joins, ...fl.spurs])
  }
  L.push("  ],")
  // Staff-only and closed parts of the map, which routing keeps visitors (or,
  // closed, everyone) out of.
  const areas = floors.flatMap((f) => (f.restricted ?? []).map((a) => ({ a, fl: fitted.get(f.id) })))
  if (areas.length) {
    L.push("  restrictedAreas: [")
    areas.forEach(({ a, fl }, i) => {
      if (a.kind !== "staff" && a.kind !== "closed") throw new Error(`${c.slug}: restricted[${i}] kind must be "staff" or "closed"`)
      const poly = areaPx(a).map((p) => { const q = fl.ll(p); return `{ lat: ${q.lat}, lng: ${q.lng} }` }).join(", ")
      L.push(`    { id: "${a.id ?? `area-${i + 1}`}", floor: ${fl.f.floor}, kind: "${a.kind}", ${a.label ? `label: "${esc(a.label)}", ` : ""}polygon: [${poly}], source: "map" },`)
    })
    L.push("  ],")
  }
  L.push("}")
  L.push("")
  writeFileSync(join(ROOT, "src", "lib", "venues", `${c.slug}.ts`), L.join("\n"))

  // 6. The report: what a reviewer needs to trust it.
  console.log(`${c.slug}: ${waypoints.length} places on ${floors.length} floor(s)`)
  const offNetwork = []
  for (const f of floors) {
    const fl = fitted.get(f.id)
    const all = [...fl.indoor, ...fl.outdoor, ...fl.joins, ...fl.spurs]
    const pieces = components(all, STITCH_M / fl.mPerPx)
    const nodes = all.flat()
    const here = waypoints.filter((w) => w.fl === fl)
    const off = here.filter((w) => !nodes.some((n) => Math.hypot(n[0] - w.px[0], n[1] - w.px[1]) * fl.mPerPx <= SNAP_M)).map((w) => w.name)
    offNetwork.push(...off)
    const tag = multi ? `  [${f.id}] ` : "  "
    if (multi) console.log(`${tag}${here.length} places`)
    console.log(`${tag}${fl.indoor.length} indoor + ${fl.outdoor.length} outdoor route lines, ${fl.spurs.length} spurs, ${(f.restricted ?? []).length} restricted area(s), ${fl.staffLines.size} staff path(s)`)
    console.log(`${tag}placement: ${f.placement.fit}, ${(f.placement.gcps ?? f.placement.pairs).length} control points, RMS ${fl.fit.rmsM.toFixed(1)} m; ` +
      `${fl.fit.metresPerPx.x.toFixed(3)} m/px across, ${fl.fit.metresPerPx.y.toFixed(3)} m/px down` + (fl.fit.turnDeg !== undefined ? `, turned ${fl.fit.turnDeg.toFixed(1)}°` : ""))
    for (const r of fl.fit.residuals) console.log(`${tag}  ${r.metres.toFixed(1)} m  ${r.note ?? ""}`)
    console.log(`${tag}network: ${pieces.length} connected piece(s) at ${STITCH_M} m` + (pieces.length > 1 ? ` (largest ${Math.round(pieces[0].reduce((s, l) => s + lengthOf(l), 0) * fl.mPerPx)} m; the rest ${pieces.slice(1).map((g) => Math.round(g.reduce((s, l) => s + lengthOf(l), 0) * fl.mPerPx) + " m").join(", ")})` : ""))
    if (fl.unjoined.length) console.log(`${tag}not joined to a route (more than ${MAX_SPUR_M} m from one): ${fl.unjoined.join("; ")}`)
    if (off.length) console.log(`${tag}more than ${SNAP_M} m from a route node: ${off.join("; ")}`)
  }
  return { slug: c.slug, places: waypoints.length, offNetwork }
}

const args = process.argv.slice(2)
const configs = args.length ? args : readdirSync(join(ROOT, "data", "curated")).filter((f) => f.endsWith(".json")).map((f) => join(ROOT, "data", "curated", f))
for (const path of configs) await build(path.startsWith("/") ? path : join(process.cwd(), path))
