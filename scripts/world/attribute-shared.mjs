// Give the maps found on shared health-system websites to the hospital they
// name inside them.
//
// One website often serves twenty hospitals (mercy.net, ahn.org), and a map
// there whose link and file name do not name its hospital ("campus-map.pdf")
// is left out by the pipeline: guessing is how a sister hospital's map ends up
// on the wrong one. But the map itself almost always says, in its title:
// "Mercy Hospital Jefferson — Campus Map". This downloads each such document
// (PDFs and pictures that look like a floor plan or site map), reads its words
// (a PDF's text, a picture's OCR) and, when they name exactly one of that
// site's hospitals (lib/plans.mjs attributeByText), records it in
// data/world/plan-candidates.json as that hospital's, with
// attributedBy: "document-text". The usual pipeline takes it from there
// (site-plans/more-maps.mjs), and publish-site-plans.mjs's review treats the
// name as checked.
//
// Each document is read once (checkedText is recorded), so re-running only
// reads new ones. Downloads are kept in map/world/shared/ (not in git).
//
// Run: node scripts/world/attribute-shared.mjs --countries US [--limit N]
import { PDF_OPTIONS } from "../maps/lib/pdf-options.mjs"
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "fs"
import { createHash } from "crypto"
import { fetchFile } from "../nhs/lib/net.mjs"
import { readJson, writeJson, repoPath, log } from "../nhs/lib/paths.mjs"
import { attributeByText } from "./lib/plans.mjs"
import { browserAvailable, browserBuffer, closeBrowser, refusedDownload } from "../nhs/lib/browser.mjs"
import { isImageFile, ocrText, closeOcr, OCR_INSTALL } from "../maps/extract-image.mjs"

const STAGE = "attribute-shared"
process.on("uncaughtException", (err) => console.error(`[${STAGE}] uncaught exception, continuing: ${err?.stack || err}`))
process.on("unhandledRejection", (err) => console.error(`[${STAGE}] unhandled rejection, continuing: ${err?.stack || err}`))

const arg = (name, def) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : def)
const COUNTRIES = arg("--countries", "US").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean)
const LIMIT = Number(arg("--limit", Infinity))
const OUT = repoPath("data", "world", "plan-candidates.json")
const DIR = repoPath("map", "world", "shared")
const KINDS = new Set(["floor-plan", "site-map"])
const MAX_BYTES = 40 * 1024 * 1024
const PAUSE_MS = 1500
const WORKERS = 4

const doc = readJson(OUT)
if (!doc?.candidates) {
  console.error(`[${STAGE}] no data/world/plan-candidates.json: run node scripts/world/discover-plans.mjs first`)
  process.exit(1)
}
mkdirSync(DIR, { recursive: true })

const todo = doc.candidates.filter(
  (c) =>
    COUNTRIES.includes(c.country) && !c.hospitalId && !c.checkedText && (c.siteHospitals?.length ?? 0) > 1 &&
    KINDS.has(c.kind) && ["high", "medium"].includes(c.confidence) && ["pdf", "image"].includes(c.format ?? "pdf")
).slice(0, LIMIT === Infinity ? undefined : LIMIT)
log(STAGE, `${todo.length} map document(s) on shared websites to read`)

function extOf(c) {
  if ((c.format ?? "pdf") === "pdf") return "pdf"
  const m = /\.(png|jpe?g|gif|webp|bmp|tiff?)(\?|$)/i.exec(c.url)
  return m ? m[1].toLowerCase() : "jpg"
}

async function pdfText(file) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const task = getDocument({ data: new Uint8Array(readFileSync(file)), ...PDF_OPTIONS })
  const pdf = await task.promise
  const parts = []
  try {
    const meta = await pdf.getMetadata()
    if (meta?.info?.Title) parts.push(meta.info.Title)
  } catch {}
  for (let p = 1; p <= Math.min(pdf.numPages, 3); p++) {
    const tc = await (await pdf.getPage(p)).getTextContent()
    parts.push(tc.items.map((it) => it.str).join(" "))
  }
  await task.destroy()
  return parts.join(" \n ")
}

let named = 0, none = 0, failed = 0, done = 0, ocrMissing = false
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function readOne(c) {
  const file = `${DIR}/${createHash("sha1").update(c.url).digest("hex").slice(0, 16)}.${extOf(c)}`
  if (!existsSync(file)) {
    let buf
    try {
      ;({ buf } = await fetchFile(c.url))
    } catch (err) {
      // Refused by a site's firewall: once more in a real browser.
      if (!refusedDownload(err.message) || !(await browserAvailable())) throw err
      ;({ buf } = await browserBuffer(c.url))
    }
    if (buf.length > MAX_BYTES) throw new Error("too large")
    writeFileSync(file, buf)
    await sleep(PAUSE_MS)
  }
  let text
  if (isImageFile(file)) {
    try {
      text = await ocrText(file, { country: c.country })
    } catch (err) {
      if (/not installed/.test(err.message)) { ocrMissing = true; return "skip" }
      throw err
    }
  } else text = await pdfText(file)
  const hit = attributeByText(c.siteHospitals, `${c.linkText ?? ""} ${text}`)
  c.checkedText = true
  if (!hit) return null
  c.hospitalId = hit.row.id
  c.hospitalName = hit.row.name
  c.attributedBy = "document-text"
  c.attributedWords = hit.words
  return hit.row.name
}

// One worker per group of websites, so no site is asked for two files at once.
const bySite = new Map()
for (const c of todo) {
  if (!bySite.has(c.website)) bySite.set(c.website, [])
  bySite.get(c.website).push(c)
}
const queues = Array.from({ length: WORKERS }, () => [])
;[...bySite.values()].forEach((list, i) => queues[i % WORKERS].push(...list))

async function worker(queue) {
  for (const c of queue) {
    let result
    try {
      result = await readOne(c)
    } catch (err) {
      // A download that failed for a dropped connection is tried again on the
      // next run; a file the site says is gone (404, 410) is not.
      failed++
      if (/HTTP (404|410)\b/.test(err.message ?? "")) c.checkedText = true
      log(STAGE, `  could not read ${c.url}: ${String(err.message || err).slice(0, 100)}`)
      continue
    }
    done++
    if (result === "skip") continue
    if (result) { named++; log(STAGE, `  ${result}  <-  ${c.url}`) }
    else none++
    if (done % 25 === 0) {
      writeJson(OUT, doc)
      log(STAGE, `  … saved (${done}/${todo.length} read, ${named} matched to a hospital)`)
    }
  }
}
await Promise.all(queues.map(worker))
writeJson(OUT, doc)
// Closing either can hang on some machines; the results are already saved.
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))])
await within(closeOcr(), 15_000)
await within(closeBrowser(), 15_000)
log(STAGE, `done: ${named} matched to a hospital, ${none} name none or several, ${failed} could not be read`)
if (ocrMissing) log(STAGE, `pictures were skipped: the OCR reader is not installed. Run once: ${OCR_INSTALL}`)
log(STAGE, "next: node scripts/world/site-plans/more-maps.mjs --countries " + COUNTRIES.join(","))

// Open connections (keep-alive sockets, the OCR reader, the browser) can keep
// Node running after the work is done, and the overnight script waits for it to
// exit: end here.
process.exit(process.exitCode ?? 0)
