// Download the approved floor-plan PDFs (and, approved with --images, picture maps). Unchanged from backup/legacy-
// world-pipeline's scripts/world/fetch-plans.mjs. Downloads land in
// map/world/, gitignored like NHS's map/ — this CI job's own temp disk, torn
// down with the runner.
//
// Run: node scripts/world/site-plans/fetch.mjs --countries US,CA
import { writeFileSync, existsSync, rmSync } from "fs"
import { dirname } from "path"
import { fetchBuffer } from "../../nhs/lib/net.mjs"
import { dataPath, repoPath, readJson, writeJson, ensureDir, log } from "../../nhs/lib/paths.mjs"
import { countriesFromArgs } from "./lib.mjs"
import { isImageFile } from "../../maps/extract-image.mjs"

// Addresses of resized copies of a picture, and how to get the original:
//   WordPress  .../campus-map-300x200.jpg                        -> .../campus-map.jpg
//   Drupal     .../files/styles/scale_975/public/2021/map.jpg     -> .../files/2021/map.jpg
//   Adobe AEM  .../map.jpg/_jcr_content/renditions/cq5dam.web.1440.1863.jpeg -> .../map.jpg
function originalOf(url) {
  return url
    .replace(/-\d{2,4}x\d{2,4}(\.(?:png|jpe?g|gif|webp))(\?|$)/i, "$1$2")
    .replace(/\/files\/styles\/[^/]+\/public\//i, "/files/")
    .replace(/(\.(?:png|jpe?g|gif|webp))\/_jcr_content\/renditions\/[^?#]*/i, "$1")
    .replace(/\?itok=[^&#]*$/i, "")
}
const THUMB = { test: (url) => originalOf(url) !== url }

function looksLikeImage(buf) {
  const b = buf.subarray(0, 12)
  const ascii = b.toString("latin1")
  return (
    (b[0] === 0x89 && ascii.slice(1, 4) === "PNG") ||
    (b[0] === 0xff && b[1] === 0xd8) ||
    ascii.startsWith("GIF8") ||
    (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") ||
    ascii.startsWith("BM") ||
    ascii.startsWith("II*") || ascii.startsWith("MM\x00*")
  )
}

const STAGE = "site-plans-fetch"
const COUNTRIES = countriesFromArgs()

for (const countryCode of COUNTRIES) {
  const sourcesPath = dataPath("world", `plan-sources-${countryCode.toLowerCase()}.json`)
  const doc = readJson(sourcesPath)
  if (!doc) {
    log(STAGE, `${countryCode}: no plan-sources file — approve.mjs found nothing or wasn't run`)
    continue
  }

  // Already downloaded on an earlier run: not fetched again.
  const pending = (doc.sources ?? []).filter(
    (s) => s.url && (!(s.sha256 && existsSync(repoPath(s.file))) || (isImageFile(s.file) && THUMB.test(s.url) && !s.fullSizeTried))
  )
  log(STAGE, `${countryCode}: ${pending.length} source(s) with a URL`)

  let failures = 0
  for (const source of pending) {
    const target = repoPath(source.file)
    try {
      // A picture saved as a resized copy ("campus-map-300x200.jpg", the way
      // WordPress names its thumbnails) is too small to read; the full-size
      // original is usually at a predictable address (originalOf). Try that first.
      let got = null
      const original = isImageFile(source.file) ? originalOf(source.url) : source.url
      source.fullSizeTried = true
      if (original !== source.url) {
        try {
          got = await fetchBuffer(original)
          if (!looksLikeImage(got.buf)) got = null
          else log(STAGE, `  full-size picture: ${original}`)
        } catch {
          got = null
        }
      }
      const { buf, sha256, contentType } = got ?? (await fetchBuffer(source.url))
      if (isImageFile(source.file)) {
        // A picture map: check the bytes really are an image (a CMS often
        // answers a missing file with an HTML page), and not a thumbnail.
        if (!looksLikeImage(buf)) throw new Error(`not an image (content-type: ${contentType || "none"})`)
        if (buf.length < 30 * 1024) throw new Error(`image too small to be a readable map (${(buf.length / 1024).toFixed(0)}KB)`)
      } else if (!/pdf/i.test(contentType) && !buf.subarray(0, 5).toString("latin1").startsWith("%PDF")) {
        throw new Error(`not a PDF (content-type: ${contentType || "none"})`)
      }
      ensureDir(dirname(target))
      writeFileSync(target, buf)
      // Words read from an earlier copy of this file no longer apply.
      rmSync(`${target}.labels.json`, { force: true })
      rmSync(`${target}.text.json`, { force: true })
      for (const f of [`${target}.p1.png`, `${target}.p1.png.labels.json`, `${target}.p1.png.text.json`]) rmSync(f, { force: true })
      source.sha256 = sha256
      source.bytes = buf.length
      source.fetchedAt = new Date().toISOString()
      log(STAGE, `${source.file} <- ${source.url} (${(buf.length / 1024).toFixed(0)}KB)`)
    } catch (err) {
      failures++
      console.error(`[${STAGE}] FAILED ${source.file}: ${err.message}`)
    }
  }

  writeJson(sourcesPath, doc)
  log(STAGE, `${countryCode}: done: ${pending.length - failures} fetched, ${failures} failed`)
}
