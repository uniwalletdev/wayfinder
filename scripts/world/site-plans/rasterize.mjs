// Rasterise each drafted sheet's PDF page to SVG. Adapted from backup/
// legacy-world-pipeline's scripts/world/generate-floorplans.mjs — same
// renderer (pdf2svg.mjs), same per-slug output convention. Reads
// data/world/mapped-sites.json directly rather than through
// scripts/maps/sheets.mjs's readSheets(), which is hardcoded to the NHS
// config path (data/mapped-sites.json) and shared with the live NHS
// pipeline — not something to repoint for this. normaliseFloors() is a pure
// function and safe to reuse as-is.
//
// Run: node scripts/world/site-plans/rasterize.mjs
import { pdfPageToSvg } from "../../maps/pdf2svg.mjs"
import { isImageFile, imageToSvg, renderPdfPage } from "../../maps/extract-image.mjs"
import { existsSync } from "fs"
import { normaliseFloors } from "../../maps/sheets.mjs"
import { writeFileSync, mkdirSync } from "fs"
import { dataPath, readJson, log } from "../../nhs/lib/paths.mjs"

const STAGE = "site-plans-rasterize"
const TOO_BIG = 4 * 1024 * 1024
const sheetsDoc = readJson(dataPath("world", "mapped-sites.json"), { sheets: [] })
const MAPS = sheetsDoc.sheets.flatMap((s) => normaliseFloors(s).map((f) => [f.file, f.page, s.slug, f.image]))

// One unreadable PDF must not stop the other hundreds: log it and carry on.
let ok = 0
let failed = 0
for (const [file, page, slug, image] of MAPS) {
  try {
    // A picture map is embedded as it is; a PDF page is redrawn as vectors.
    let { svg, width, height } = isImageFile(file) ? await imageToSvg(file) : await pdfPageToSvg(file, page)
    // A page whose drawing is thousands of tiny shapes (a scan traced into
    // vectors, or heavy artwork) redraws as an SVG far too big to publish
    // (build.mjs refuses over 5 MB): show it as a picture of the page instead.
    // The names were read from the PDF's text, and line up with the picture.
    if (!isImageFile(file) && svg.length > TOO_BIG) {
      const png = `${file}.p${page}.png`
      if (!existsSync(png)) await renderPdfPage(file, page, png)
      ;({ svg, width, height } = await imageToSvg(png))
      log(STAGE, `${slug}/${image}: drawing too large, shown as a picture of the page`)
    }
    mkdirSync(`public/floorplans/${slug}`, { recursive: true })
    writeFileSync(`public/floorplans/${slug}/${image}.svg`, svg)
    ok++
    log(STAGE, `${slug}/${image}: ${Math.round(width)}x${Math.round(height)} ${(svg.length / 1024).toFixed(0)}KB`)
  } catch (err) {
    failed++
    console.error(`[${STAGE}] ${slug}/${image}: failed — ${String(err.message || err).slice(0, 200)} (${file} p.${page})`)
  }
}
log(STAGE, `done — ${ok} plan(s) rasterised, ${failed} failed`)
