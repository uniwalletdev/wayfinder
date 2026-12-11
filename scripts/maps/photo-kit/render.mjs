#!/usr/bin/env node
// A drawing (an SVG draw-schematic.mjs made, in a curated config's reference
// pixels) as a PNG to look at: the whole of it, or a piece
// (.claude/skills/map-photo/SKILL.md).
//
//   node scripts/maps/photo-kit/render.mjs <drawing.svg> <out.png> [scale] [x0 y0 x1 y1]
//
// scale: output pixels per reference pixel (default 0.4). The piece must lie
// inside the drawing.
import { readFileSync } from "node:fs"
import sharp from "sharp"

const [svgPath, out, scaleArg, ...box] = process.argv.slice(2)
if (!svgPath || !out) {
  console.error("usage: render.mjs <drawing.svg> <out.png> [scale] [x0 y0 x1 y1]")
  process.exit(1)
}
const svg = readFileSync(svgPath)
const k = Number(scaleArg ?? 0.4)
let img = sharp(svg, { density: 72 * k })
const meta = await sharp(svg).metadata()
if (box.length === 4) {
  const [x0, y0, x1, y1] = box.map(Number)
  const left = Math.max(0, Math.round(x0 * k)), top = Math.max(0, Math.round(y0 * k))
  const width = Math.min(Math.round((x1 - x0) * k), Math.round(meta.width * k) - left)
  const height = Math.min(Math.round((y1 - y0) * k), Math.round(meta.height * k) - top)
  img = img.extract({ left, top, width, height })
}
await img.flatten({ background: "#ffffff" }).png().toFile(out)
console.log(out)
