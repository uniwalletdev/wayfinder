import { pdfPageToSvg } from "./pdf2svg.mjs";
import { isImageFile, imageToSvg, renderPdfPage } from "./extract-image.mjs";
import { existsSync } from "fs";
import sharp from "sharp";
import { writeFileSync, mkdirSync } from "fs";
import { readSheets } from "./sheets.mjs";

// [pdf file, page, venue-slug, image basename] — derived from
// data/mapped-sites.json, which build-venues.mjs reads too. These used to be two
// hand-kept arrays in two files.
//
// One row per FLOOR, not per sheet: a venue with nine levels needs nine SVGs.
// readSheets gives single-floor sheets a synthesised floor, so this loop does
// not care which kind it is looking at.
export const MAPS = readSheets().flatMap((s) => s.floors.map((f) => [f.file, f.page, s.slug, f.image]));

if (process.argv[1].endsWith("generate-all.mjs")) {
  const thumbOut = process.argv[2];
  if (thumbOut) mkdirSync(thumbOut, { recursive: true });
  let failed = 0;
  for (const [file, page, slug, image] of MAPS) {
   // One unreadable sheet is reported and skipped, not the end of every other
   // venue's drawing.
   try {
    // No paper: the plan is a layer over the basemap, not a sheet laid on top
    // of it. See pdfPageToSvg's note on pageBackground.
    // A picture map is embedded as it is; a PDF page is redrawn as vectors,
    // unless that drawing is far too big to publish (thousands of tiny shapes),
    // when a picture of the page is shown instead.
    let { svg, width, height } = isImageFile(file) ? await imageToSvg(file) : await pdfPageToSvg(file, page);
    if (!isImageFile(file) && svg.length > 4 * 1024 * 1024) {
      const png = `${file}.p${page}.png`;
      if (!existsSync(png)) await renderPdfPage(file, page, png);
      ({ svg, width, height } = await imageToSvg(png));
    }
    mkdirSync(`public/floorplans/${slug}`, { recursive: true });
    writeFileSync(`public/floorplans/${slug}/${image}.svg`, svg);
    // One thumbnail per venue, from whichever floor comes first — the preview
    // exists to check placement, and every floor shares one anchor. Flattened
    // onto white, because a review thumbnail on a transparent background is
    // a page of floating labels.
    const thumb = () => sharp(Buffer.from(svg)).flatten({ background: "#ffffff" }).resize({ width: 900 }).png();
    if (thumbOut && image === "sitemap") await thumb().toFile(`${thumbOut}/${slug}.png`);
    else if (thumbOut) await thumb().toFile(`${thumbOut}/${slug}-${image}.png`);
    console.log(`${slug}/${image}: ${Math.round(width)}x${Math.round(height)}  ${(svg.length/1024).toFixed(0)}KB`);
   } catch (err) {
    failed++;
    console.error(`${slug}/${image}: FAILED (${file}): ${err.message}`);
   }
  }
  if (failed) {
    console.error(`${failed} plan(s) could not be drawn; the rest are done.`);
    process.exitCode = 1;
  }
}
