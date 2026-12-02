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

// ---- Drawings that are not north-up -----------------------------------------
//
// fitAxes needs the drawing north-up. Plenty are not: a campus map turned on
// its side to fit a portrait page (Cleveland Clinic's), a site plan drawn
// square to the hospital's own walls, a floor plan with its compass rose at an
// angle. These fit the drawing as a whole and then turn it north-up for the
// map, so a plan's image lies on the ground the way the building does.

// Least squares for the unknowns of a linear system given its rows: the
// normal equations, solved by Gaussian elimination with partial pivoting.
function solveLsq(rows, rhs) {
  const n = rows[0].length
  const ata = Array.from({ length: n }, () => new Array(n).fill(0))
  const atb = new Array(n).fill(0)
  rows.forEach((r, k) => {
    for (let i = 0; i < n; i++) {
      atb[i] += r[i] * rhs[k]
      for (let j = 0; j < n; j++) ata[i][j] += r[i] * r[j]
    }
  })
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(ata[r][c]) > Math.abs(ata[p][c])) p = r
    if (Math.abs(ata[p][c]) < 1e-12) return null
    ;[ata[c], ata[p]] = [ata[p], ata[c]]
    ;[atb[c], atb[p]] = [atb[p], atb[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = ata[r][c] / ata[c][c]
      for (let j = c; j < n; j++) ata[r][j] -= f * ata[c][j]
      atb[r] -= f * atb[c]
    }
  }
  return atb.map((v, i) => v / ata[i][i])
}

// Place a drawing by its control points, turned however it is drawn.
//   "affine" (three or more points): each axis its own scale, and a shear;
//     what a schematic drawn out of proportion needs.
//   "similarity" (two or more): one scale and a turn; for a plan drawn to
//     scale, or when there are too few points to trust an affine fit.
// Positions are worked in metres east and north of the points' middle.
export function fitAffine(gcps, { similarity = false } = {}) {
  const need = similarity ? 2 : 3
  if (!Array.isArray(gcps) || gcps.length < need) throw new Error(`fitAffine needs ${need} or more control points`)
  const lat0 = gcps.reduce((s, g) => s + g.world[0], 0) / gcps.length
  const lng0 = gcps.reduce((s, g) => s + g.world[1], 0) / gcps.length
  const kx = mPerLng(lat0)
  const E = gcps.map((g) => (g.world[1] - lng0) * kx)
  const N = gcps.map((g) => (g.world[0] - lat0) * M_PER_LAT)
  let A, B
  if (similarity) {
    // Image y runs down and north runs up, so the drawing is mirrored against
    // the ground: E = a·x + b·y + c, N = b·x − a·y + d.
    const rows = [], rhs = []
    gcps.forEach((g, i) => {
      const [x, y] = g.px
      rows.push([x, y, 1, 0]); rhs.push(E[i])
      rows.push([-y, x, 0, 1]); rhs.push(N[i])
    })
    const s = solveLsq(rows, rhs)
    if (!s) throw new Error("fitAffine: the control points do not fix a placement")
    const [a, b, c, d] = s
    A = [a, b, c]
    B = [b, -a, d]
  } else {
    const rows = gcps.map((g) => [g.px[0], g.px[1], 1])
    A = solveLsq(rows, E)
    B = solveLsq(rows, N)
    if (!A || !B) throw new Error("fitAffine: the control points are in a line; add one off it")
  }
  const en = (x, y) => [A[0] * x + A[1] * y + A[2], B[0] * x + B[1] * y + B[2]]
  const toLatLng = (x, y) => {
    const [e, n] = en(x, y)
    return { lat: lat0 + n / M_PER_LAT, lng: lng0 + e / kx }
  }
  const det = A[0] * B[1] - A[1] * B[0]
  const toPx = (lat, lng) => {
    const e = (lng - lng0) * kx - A[2], n = (lat - lat0) * M_PER_LAT - B[2]
    return [(B[1] * e - A[1] * n) / det, (A[0] * n - B[0] * e) / det]
  }
  const residuals = gcps.map((g, i) => {
    const [e, n] = en(g.px[0], g.px[1])
    return { note: g.note, metres: Math.hypot(e - E[i], n - N[i]) }
  })
  return {
    toLatLng,
    toPx,
    residuals,
    rmsM: Math.sqrt(residuals.reduce((s, r) => s + r.metres ** 2, 0) / residuals.length),
    metresPerPx: { x: Math.hypot(A[0], B[0]), y: Math.hypot(A[1], B[1]) },
    // How far the drawing's x-axis is turned from east, anticlockwise, in
    // degrees: 0 for a north-up drawing, 90 for one whose top is west.
    turnDeg: (Math.atan2(B[0], A[0]) * 180) / Math.PI,
    matrix: { A, B, lat0, lng0, kx },
  }
}

// A fitted drawing turned north-up: the size of the image that shows it with
// rows running west to east and north to south, the SVG matrix that takes a
// reference pixel of the drawing to a pixel of that image, and the image's
// corners on the world (what a map overlay is stretched between).
export function northUp(fit, frame, res) {
  const { A, B, lat0, lng0, kx } = fit.matrix
  const r = res ?? (fit.metresPerPx.x + fit.metresPerPx.y) / 2
  const [x0, y0, x1, y1] = frame
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [A[0] * x + A[1] * y + A[2], B[0] * x + B[1] * y + B[2]])
  const eMin = Math.min(...corners.map((c) => c[0])), eMax = Math.max(...corners.map((c) => c[0]))
  const nMin = Math.min(...corners.map((c) => c[1])), nMax = Math.max(...corners.map((c) => c[1]))
  // Whole pixels, without a rounding error of a thousandth adding one.
  const width = Math.max(1, Math.ceil((eMax - eMin) / r - 1e-3))
  const height = Math.max(1, Math.ceil((nMax - nMin) / r - 1e-3))
  return {
    width,
    height,
    res: r,
    // SVG matrix(a b c d e f): x' = a·x + c·y + e, y' = b·x + d·y + f.
    matrix: [A[0] / r, -B[0] / r, A[1] / r, -B[1] / r, (A[2] - eMin) / r, (nMax - B[2]) / r],
    sw: { lat: lat0 + (nMax - height * r) / M_PER_LAT, lng: lng0 + eMin / kx },
    ne: { lat: lat0 + nMax / M_PER_LAT, lng: lng0 + (eMin + width * r) / kx },
  }
}

const fmt = (v) => +v.toFixed(6)

// A cropped drawing (cropAndMask's output, in page units) turned north-up.
// `scale` turns page units into reference pixels, as for cropAndMask.
export function reprojectSvg(cropped, up, scale) {
  const open = cropped.match(/<svg\b[^>]*>/)
  if (!open) throw new Error("reprojectSvg: not an SVG document")
  const [a, b, c, d, e, f] = up.matrix
  const head = open[0]
    .replace(/\s(width|height)="[^"]*"/g, "")
    .replace(/viewBox="[^"]*"/, `viewBox="0 0 ${up.width} ${up.height}" width="${up.width}" height="${up.height}"`)
  const body = cropped.slice(open.index + open[0].length, cropped.lastIndexOf("</svg>"))
  return `${head}<g transform="matrix(${fmt(a * scale)} ${fmt(b * scale)} ${fmt(c * scale)} ${fmt(d * scale)} ${fmt(e)} ${fmt(f)})">${body}</g></svg>\n`
}

// A picture of the drawing (the frame's part of it, as a data URI) turned
// north-up, with the masked parts cut out, as SVG to be rendered to an image.
export function rasterLayerSvg(dataUri, frame, masks, up) {
  const [x0, y0, x1, y1] = frame
  const w = x1 - x0, h = y1 - y0
  const holes = masks.map((m) => areaPx(m)).map((pts) => `<polygon points="${pts.map((p) => p.join(",")).join(" ")}" fill="#000"/>`).join("")
  const [a, b, c, d, e, f] = up.matrix
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${up.width} ${up.height}" width="${up.width}" height="${up.height}">` +
    `<defs><mask id="m" maskUnits="userSpaceOnUse" x="${x0}" y="${y0}" width="${w}" height="${h}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#fff"/>${holes}</mask></defs>` +
    `<g transform="matrix(${fmt(a)} ${fmt(b)} ${fmt(c)} ${fmt(d)} ${fmt(e)} ${fmt(f)})"><image mask="url(#m)" x="${x0}" y="${y0}" width="${w}" height="${h}" preserveAspectRatio="none" href="${dataUri}" xlink:href="${dataUri}"/></g></svg>`
  )
}

// A picture's background made see-through: every pixel within `tol` of `rgb`
// on each channel gets alpha 0, so a floor drawn as a diagram on a white page
// shows the map round its corridors instead of a white box. `data` is raw
// RGBA (4 channels); a new buffer is returned.
export function clearColour(data, rgb, tol = 0) {
  const out = Buffer.from(data)
  for (let i = 0; i < out.length; i += 4) {
    if (Math.abs(out[i] - rgb[0]) <= tol && Math.abs(out[i + 1] - rgb[1]) <= tol && Math.abs(out[i + 2] - rgb[2]) <= tol) out[i + 3] = 0
  }
  return out
}

// Morphological closing of a mask: grow it by `r` cells, then shrink it back.
// Small holes (a street's name printed across it, the gaps of a crosswalk's
// stripes) are filled; the shape of everything else is kept.
export function closeMask(mask, w, h, r) {
  if (!r) return mask
  const pass = (src, horizontal, grow) => {
    const out = new Uint8Array(w * h)
    const [n, m] = horizontal ? [h, w] : [w, h]
    for (let i = 0; i < n; i++) {
      const at = (j) => (horizontal ? i * w + j : j * w + i)
      let count = 0
      for (let j = 0; j < Math.min(r, m); j++) count += src[at(j)]
      for (let j = 0; j < m; j++) {
        if (j + r < m) count += src[at(j + r)]
        if (j - r - 1 >= 0) count -= src[at(j - r - 1)]
        const span = Math.min(m - 1, j + r) - Math.max(0, j - r) + 1
        out[at(j)] = grow ? (count > 0 ? 1 : 0) : count === span ? 1 : 0
      }
    }
    return out
  }
  const grown = pass(pass(mask, true, true), false, true)
  return pass(pass(grown, true, false), false, false)
}

// Centre-lines of a mask of a picture: which pixels are walkable (a corridor's
// colour, say), thinned to the middle of each run. `mask` covers the frame
// only, one cell per `step` reference pixels.
export function traceMask(mask, w, h, frame, step = 1, { spurPx = 15, tolPx = 2, minPx = 30 } = {}) {
  const [x0, y0] = frame
  const toPx = ([cx, cy]) => [+(x0 + cx * step).toFixed(1), +(y0 + cy * step).toFixed(1)]
  return pruneSpurs(traceSkeleton(thin(mask, w, h), w, h), spurPx / step)
    .map((l) => simplify(l, tolPx / step).map(toPx))
    .filter((l) => lengthOf(l) >= minPx)
}

// Centre-lines of the space between the shapes of a drawing: the streets of a
// campus map that draws its blocks and buildings and leaves the roads as the
// bare page. Every fill inside the frame blocks; what is left is thinned.
export function traceGaps(fills, frame, scale, { spurPx = 15, tolPx = 2, minPx = 30, step = 1 } = {}) {
  const [x0, y0, x1, y1] = frame.map((v) => v / scale)
  const s = step / scale
  const gw = Math.round((x1 - x0) / s), gh = Math.round((y1 - y0) / s)
  const grid = makeGrid(gw, gh)
  for (const f of fills) fillPolygon(grid, f.rings.map((r) => r.map(([x, y]) => [(x - x0) / s, (y - y0) / s])), 1)
  const free = grid.cells.map((v) => (v ? 0 : 1))
  const toPx = ([cx, cy]) => [+((x0 + cx * s) * scale).toFixed(1), +((y0 + cy * s) * scale).toFixed(1)]
  return pruneSpurs(traceSkeleton(thin(free, gw, gh), gw, gh), spurPx / step)
    .map((l) => simplify(l, tolPx / step).map(toPx))
    .filter((l) => lengthOf(l) >= minPx)
}
