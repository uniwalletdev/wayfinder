// Checks scripts/maps/lib/curated.mjs, the pure half of the curated-sheet
// builder, on shapes whose answer is known.
//
// Run: node scripts/maps/test/curated.test.mjs
import { fitAxes, components, attach, lengthOf, cropAndMask, areaPx } from "../lib/curated.mjs"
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

report()
