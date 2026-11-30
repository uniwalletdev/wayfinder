// Checks scripts/maps/lib/curated.mjs, the pure half of the curated-sheet
// builder, on shapes whose answer is known.
//
// Run: node scripts/maps/test/curated.test.mjs
import { fitAxes, fitAffine, northUp, reprojectSvg, traceMask, clearColour, components, attach, lengthOf, cropAndMask, areaPx } from "../lib/curated.mjs"
import { group, check, report } from "../../nhs/test/harness.mjs"

const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol

group("placing a north-up drawing by its two axes")
{
  // A drawing 1000 px across 0.01° of longitude and 500 px down 0.004° of
  // latitude: proportions no single scale could follow.
  const gcps = [
    { px: [0, 0], world: [51.504, -0.11], note: "nw" },
    { px: [1000, 0], world: [51.504, -0.1], note: "ne" },
    { px: [0, 500], world: [51.5, -0.11], note: "sw" },
    { px: [1000, 500], world: [51.5, -0.1], note: "se" },
  ]
  const fit = fitAxes(gcps)
  const mid = fit.toLatLng(500, 250)
  check("the middle of the drawing lands in the middle", near(mid.lat, 51.502) && near(mid.lng, -0.105))
  check("exact points leave no error", fit.rmsM < 1e-6 && fit.residuals.every((r) => r.metres < 1e-6))
  check("each axis has its own scale", fit.metresPerPx.y / fit.metresPerPx.x > 1.2, JSON.stringify(fit.metresPerPx))
  // A point drawn 10 px out shows up as an error on that point.
  const off = fitAxes([...gcps.slice(0, 3), { px: [1010, 500], world: [51.5, -0.1], note: "se, drawn wide" }])
  check("a misplaced point shows in the residuals", off.residuals.find((r) => r.note === "se, drawn wide").metres > 1 && off.rmsM > 0)
  let threw = false
  try { fitAxes([{ px: [0, 0], world: [51, 0] }, { px: [0, 10], world: [51.1, 0] }]) } catch { threw = true }
  check("points in one column cannot place longitude", threw)
}

group("joining a destination to a route")
{
  const lines = [[[0, 0], [100, 0]], [[100, 0], [100, 100]]]
  const s = attach(lines, [50, 20], 30)
  check("the spur starts at the nearest point of the route", s && s.from[0] === 50 && s.from[1] === 0 && near(s.distancePx, 20))
  check("and that point becomes a node of the route", lines[0].some(([x, y]) => x === 50 && y === 0) && lines[0].length === 3)
  const atNode = attach(lines, [100.4, 30], 30)
  check("a point beside a node reuses it", atNode && lines[1].length === 3)
  const endNode = attach(lines, [-0.5, 5], 30)
  check("a point by a line's end joins its end", endNode && endNode.from === lines[0][0])
  check("nothing in reach is null", attach(lines, [300, 300], 30) === null)
}

group("the pieces of a network")
{
  const a = [[0, 0], [10, 0]], b = [[10, 0], [10, 50]], c = [[200, 200], [210, 200]]
  const pieces = components([a, b, c])
  check("lines that meet are one piece, the stray another", pieces.length === 2 && pieces[0].length === 2 && pieces[1][0] === c)
  const total = (g) => g.reduce((s, l) => s + lengthOf(l), 0)
  check("the longest piece comes first", total(pieces[0]) === 60 && total(pieces[1]) === 10)
  check("a wider tolerance joins a near miss", components([a, [[13, 0], [20, 0]]], 4).length === 1 && components([a, [[13, 0], [20, 0]]], 2).length === 2)
}

group("the drawing as a map layer")
{
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300"><rect x="0" y="0" width="400" height="300" fill="#eee"/></svg>'
  // Reference pixels at twice page units.
  const out = cropAndMask(svg, [100, 50, 700, 450], [{ rect: [120, 60, 200, 100] }], 2)
  check("cropped to the frame", out.includes('viewBox="50 25 300 200"'))
  check("the masked box is cut out", out.includes('<rect x="60" y="30" width="40" height="20" fill="#000"/>'))
  check("the drawing sits inside the mask", out.includes('<g mask="url(#frame-mask)"><rect x="0" y="0" width="400" height="300" fill="#eee"/></g></svg>'))
  let threw = false
  try { cropAndMask("<div/>", [0, 0, 1, 1], [], 1) } catch { threw = true }
  check("anything but an SVG is refused", threw)
}

group("staff-only and closed areas from the configuration")
{
  check("a rect is its four corners", JSON.stringify(areaPx({ rect: [10, 20, 30, 40] })) === JSON.stringify([[10, 20], [30, 20], [30, 40], [10, 40]]))
  check("an outline is kept as drawn", areaPx({ px: [[0, 0], [5, 0], [5, 5]] }).length === 3)
  let threw = 0
  for (const bad of [{ rect: [1, 1, 1, 9] }, { px: [[0, 0], [1, 1]] }, {}]) {
    try { areaPx(bad) } catch { threw++ }
  }
  check("an area with no size, two corners or nothing is refused", threw === 3)
}

group("placing a drawing turned on its side")
{
  // A drawing whose x-axis points north and y-axis east (its top is west), at
  // 0.5 m a pixel: what a landscape campus map turned onto a portrait page is.
  const LAT0 = 41.5, LNG0 = -81.62, KX = 111320 * Math.cos((LAT0 * Math.PI) / 180)
  const world = ([x, y]) => [LAT0 + (0.5 * x) / 111320, LNG0 + (0.5 * y) / KX]
  const gcps = [[0, 0], [100, 0], [0, 200], [100, 200], [50, 80]].map((px, i) => ({ px, world: world(px), note: `p${i}` }))
  const fit = fitAffine(gcps)
  check("affine: every control point lands where it is", fit.rmsM < 0.01, fit.rmsM)
  check("the turn is read: 90° (top is west)", Math.abs(fit.turnDeg - 90) < 0.01, fit.turnDeg)
  check("scale across and down: 0.5 m a pixel", near(fit.metresPerPx.x, 0.5, 1e-4) && near(fit.metresPerPx.y, 0.5, 1e-4))
  const back = fit.toPx(...world([30, 70]))
  check("and back from the world to the drawing", near(back[0], 30, 1e-6) && near(back[1], 70, 1e-6), back)
  const sim = fitAffine(gcps.slice(0, 2).concat(gcps[3]), { similarity: true })
  check("similarity: the same placement from fewer points", sim.rmsM < 0.01 && Math.abs(sim.turnDeg - 90) < 0.01)

  const up = northUp(fit, [0, 0, 100, 200])
  check("turned north-up: 100 m east by 50 m north is 200 × 100 px at 0.5 m", up.width === 200 && up.height === 100, `${up.width}×${up.height}`)
  const at = ([x, y]) => [up.matrix[0] * x + up.matrix[2] * y + up.matrix[4], up.matrix[1] * x + up.matrix[3] * y + up.matrix[5]]
  const nw = at([100, 0]), se = at([0, 200])
  check("the drawing's north-west corner is the image's top left, its south-east the bottom right", near(nw[0], 0, 0.01) && near(nw[1], 0, 0.01) && near(se[0], 200, 0.01) && near(se[1], 100, 0.01), `${nw} ${se}`)
  check("the image's corners on the world", near(up.sw.lat, LAT0, 1e-7) && near(up.ne.lat, LAT0 + 50 / 111320, 1e-7) && near(up.sw.lng, LNG0, 1e-7) && near(up.ne.lng, LNG0 + 100 / KX, 1e-7))
  const svg = reprojectSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 100"><rect/></svg>', up, 2)
  check("an SVG is wrapped in the turn, at the new size", svg.includes('viewBox="0 0 200 100"') && svg.includes('width="200"') && /<g transform="matrix\([^)]+\)"><rect\/><\/g><\/svg>/.test(svg))
  let threw = false
  try { fitAffine([{ px: [0, 0], world: [51, 0] }, { px: [10, 0], world: [51, 0.001] }, { px: [20, 0], world: [51, 0.002] }]) } catch { threw = true }
  check("three points in a line do not fix an affine placement", threw)
}

group("tracing a corridor in a picture")
{
  // A corridor 5 cells wide and 60 long, one cell per 2 reference pixels,
  // in a frame that starts at (100, 200).
  const w = 64, h = 9
  const mask = new Uint8Array(w * h)
  for (let y = 2; y < 7; y++) for (let x = 2; x < 62; x++) mask[y * w + x] = 1
  const lines = traceMask(mask, w, h, [100, 200], 2, { spurPx: 6, minPx: 20 })
  check("one centre-line", lines.length === 1, lines.length)
  const xs = lines[0].map((p) => p[0]), ys = lines[0].map((p) => p[1])
  check("along the corridor, in reference pixels", Math.min(...xs) <= 112 && Math.max(...xs) >= 212 && ys.every((y) => near(y, 208, 2.1)), JSON.stringify(lines[0]))
}

group("a diagram's white page made see-through")
{
  // Three pixels: white, off-white, orange.
  const data = Buffer.from([255, 255, 255, 255, 250, 252, 249, 255, 232, 86, 27, 255])
  const out = clearColour(data, [255, 255, 255], 8)
  check("white and near-white lose their alpha", out[3] === 0 && out[7] === 0, [...out])
  check("a corridor's colour keeps it, and its colour", out[11] === 255 && out[8] === 232 && out[9] === 86)
  check("the input is left as it was", data[3] === 255)
}

report()
