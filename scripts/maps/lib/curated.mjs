// The pure half of scripts/maps/curated-sheet.mjs: placing a drawing on the
// world, tracing its walkable network, and linking each destination to it.
// Kept free of the PDF so scripts/maps/test/curated.test.mjs can check it on
// shapes whose answer is known.
//
// Positions are in "reference pixels": the map page rendered at a fixed width
// (2000 px), the same picture a person checks the configuration against.
import { makeGrid, fillPolygon, thin, traceSkeleton, simplify, pruneSpurs } from "./skeleton.mjs"

const M_PER_LAT = 111320
const mPerLng = (lat) => M_PER_LAT * Math.cos((lat * Math.PI) / 180)

// Least squares for y = a + b·x.
function line(xs, ys) {
  const n = xs.length
  const mx = xs.reduce((s, v) => s + v, 0) / n, my = ys.reduce((s, v) => s + v, 0) / n
  let sxx = 0, sxy = 0
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my) }
  if (sxx === 0) return null
  const b = sxy / sxx
  return { a: my - b * mx, b }
}

// Place a north-up drawing by fitting each axis on its own: latitude from the
// drawing's y, longitude from its x. Four numbers, which is exactly what an
// image overlay stretched between two corners can show, and it absorbs the
// thing a hand-drawn campus map gets most wrong: its proportions. A schematic
// is drawn to fit the page, so a block can be a third wider on paper than on
// the ground (GOSH's was 18.6% out), and one uniform scale cannot follow that.
//
// It cannot follow a turn. The residuals say whether the drawing really is
// north-up: a turned drawing leaves errors that grow towards its corners.
export function fitAxes(gcps) {
  if (!Array.isArray(gcps) || gcps.length < 2) throw new Error("fitAxes needs two or more control points")
  const xs = gcps.map((g) => g.px[0]), ys = gcps.map((g) => g.px[1])
  const lats = gcps.map((g) => g.world[0]), lngs = gcps.map((g) => g.world[1])
  const fy = line(ys, lats), fx = line(xs, lngs)
  if (!fy || !fx) throw new Error("fitAxes: the control points need to differ in both x and y")
  const lat = (y) => fy.a + fy.b * y
  const lng = (x) => fx.a + fx.b * x
  const midLat = lats.reduce((s, v) => s + v, 0) / lats.length
  const residuals = gcps.map((g) => {
    const dN = (lat(g.px[1]) - g.world[0]) * M_PER_LAT
    const dE = (lng(g.px[0]) - g.world[1]) * mPerLng(midLat)
    return { note: g.note, metres: Math.hypot(dN, dE) }
  })
  return {
    toLatLng: (x, y) => ({ lat: lat(y), lng: lng(x) }),
    residuals,
    rmsM: Math.sqrt(residuals.reduce((s, r) => s + r.metres ** 2, 0) / residuals.length),
    // Metres per reference pixel along each axis: their ratio is how far the
    // drawing's proportions are from the ground's.
    metresPerPx: { x: Math.abs(fx.b) * mPerLng(midLat), y: Math.abs(fy.b) * M_PER_LAT },
  }
}

// Centre-lines of every filled shape of one colour, inside a frame, as
// polylines in reference pixels. `fills` are readSvgGeometry fills (page
// units); `scale` turns page units into reference pixels.
export function traceFills(fills, rgb, frame, scale, { spurPx = 15, tolPx = 2, minPx = 30 } = {}) {
  const [x0, y0, x1, y1] = frame.map((v) => v / scale)
  const gw = Math.round(x1 - x0), gh = Math.round(y1 - y0)
  const grid = makeGrid(gw, gh)
  let n = 0
  for (const f of fills) {
    if (f.rgb !== rgb) continue
    fillPolygon(grid, f.rings.map((r) => r.map(([x, y]) => [x - x0, y - y0])), 1)
    n++
  }
  const toPx = ([cx, cy]) => [+((cx + x0) * scale).toFixed(1), +((cy + y0) * scale).toFixed(1)]
  const lines = pruneSpurs(traceSkeleton(thin(grid.cells, gw, gh), gw, gh), spurPx / scale)
    .map((l) => simplify(l, tolPx / scale).map(toPx))
    .filter((l) => lengthOf(l) >= minPx)
  return { lines, fills: n }
}

export function lengthOf(l) {
  let s = 0
  for (let i = 0; i + 1 < l.length; i++) s += Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1])
  return s
}

// The pieces of a network that join up. Lines whose points come within `tolPx`
// of each other are one piece. Skeleton tracing splits a network at every
// junction and leaves the odd stray fragment (the inside of a roundabout, a
// car park's aisle); the stray fragments are the small pieces.
export function components(lines, tolPx = 4) {
  const parent = lines.map((_, i) => i)
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      if (find(i) === find(j)) continue
      if (lines[i].some(([ax, ay]) => lines[j].some(([bx, by]) => Math.abs(ax - bx) <= tolPx && Math.abs(ay - by) <= tolPx && Math.hypot(ax - bx, ay - by) <= tolPx))) {
        parent[find(i)] = find(j)
      }
    }
  }
  const groups = new Map()
  lines.forEach((l, i) => {
    const k = find(i)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(l)
  })
  return [...groups.values()].sort((a, b) => b.reduce((s, l) => s + lengthOf(l), 0) - a.reduce((s, l) => s + lengthOf(l), 0))
}

function nearestOnSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0
  return { t, q: [a[0] + t * dx, a[1] + t * dy] }
}

// Join a point to a network: find the nearest point of the network, put a node
// there (routing joins lines at their nodes, not along their segments), and
// return the spur from it to the point. Lines are changed in place. null when
// nothing is within `maxPx`.
export function attach(lines, p, maxPx) {
  let best = null
  lines.forEach((l, li) => {
    for (let si = 0; si + 1 < l.length; si++) {
      const { t, q } = nearestOnSegment(p, l[si], l[si + 1])
      const d = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (!best || d < best.d) best = { d, li, si, t, q }
    }
  })
  if (!best || best.d > maxPx) return null
  const l = lines[best.li]
  const at = [+best.q[0].toFixed(1), +best.q[1].toFixed(1)]
  const segLen = Math.hypot(l[best.si + 1][0] - l[best.si][0], l[best.si + 1][1] - l[best.si][1])
  // Close to an existing node: use it rather than add one beside it.
  if (best.t * segLen < 1) return { from: l[best.si], distancePx: best.d }
  if ((1 - best.t) * segLen < 1) return { from: l[best.si + 1], distancePx: best.d }
  l.splice(best.si + 1, 0, at)
  return { from: at, distancePx: best.d }
}

// A staff-only or closed area from the configuration, as corners in reference
// pixels: `rect` [x0, y0, x1, y1] for a box, or `px` [[x, y], …] for any
// outline of three or more corners.
export function areaPx(area) {
  if (Array.isArray(area?.rect) && area.rect.length === 4) {
    const [x0, y0, x1, y1] = area.rect
    if (x0 === x1 || y0 === y1) throw new Error(`area ${area.label ?? ""}: the rect has no size`)
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
  }
  if (Array.isArray(area?.px) && area.px.length >= 3) return area.px.map(([x, y]) => [x, y])
  throw new Error(`area ${area?.label ?? ""}: give a rect [x0, y0, x1, y1] or px with three or more corners`)
}

// The drawing as a map layer: cropped to the map's own frame, with the page
// furniture that sits inside the frame (a key, a QR code, an address box)
// masked out so the street map shows through where it was. `scale` turns
// page units into reference pixels.
export function cropAndMask(svg, frame, masks, scale) {
  const u = (v) => +(v / scale).toFixed(1)
  const [x0, y0, x1, y1] = frame.map(u)
  const open = svg.match(/<svg\b[^>]*>/)
  if (!open || !svg.includes("</svg>")) throw new Error("cropAndMask: not an SVG document")
  const head = open[0].replace(/viewBox="[^"]*"/, `viewBox="${x0} ${y0} ${+(x1 - x0).toFixed(1)} ${+(y1 - y0).toFixed(1)}"`)
  const holes = masks.map(({ rect: [a, b, c, d] }) => `<rect x="${u(a)}" y="${u(b)}" width="${u(c - a)}" height="${u(d - b)}" fill="#000"/>`).join("")
  const defs = `<defs><mask id="frame-mask" maskUnits="userSpaceOnUse" x="${x0}" y="${y0}" width="${+(x1 - x0).toFixed(1)}" height="${+(y1 - y0).toFixed(1)}">` +
    `<rect x="${x0}" y="${y0}" width="${+(x1 - x0).toFixed(1)}" height="${+(y1 - y0).toFixed(1)}" fill="#fff"/>${holes}</mask></defs>`
  const body = svg.slice(open.index + open[0].length, svg.lastIndexOf("</svg>"))
  return `${head}${defs}<g mask="url(#frame-mask)">${body}</g></svg>\n`
}
