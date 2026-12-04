// Maps found by hand, dropped in a folder, built with everything else.
//
// Put each map file (PDF, JPEG, PNG, GIF, WebP) in maps-to-add/<country code>/,
// named after its hospital:
//   maps-to-add/US/Cedars-Sinai Medical Center.pdf
//   maps-to-add/US/Mercy Hospital - Springfield.jpg    (a town, when the name is common)
//   maps-to-add/GB/Royal Sussex County Hospital.pdf    (NHS or not: both work)
// This matches each file to its hospital by name, copies it where the pipeline
// keeps maps, and adds it to the approved list:
//   - a UK NHS hospital: data/plan-sources.json (the NHS pipeline, uk.ps1's
//     draft / generate / build stages);
//   - any other hospital: data/world/plan-sources-<cc>.json (more-maps.mjs).
// From there it is read, drawn and checked exactly like a map the search found,
// and comes up in the same review list. A file that was added moves to
// maps-to-add/added/; one that was not stays put, and maps-to-add/NOT-ADDED.txt
// says why (no hospital of that name, or several) and which hospitals came
// closest, so the file can be renamed and picked up next run.
//
// Run: node scripts/maps/add-local-maps.mjs   (the overnight scripts run it first)
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, copyFileSync, writeFileSync, statSync } from "fs"
import { join, extname, basename } from "path"
import { createHash } from "crypto"
import { readJson, writeJson, dataPath, repoPath } from "../nhs/lib/paths.mjs"
import { distinctiveWords } from "../world/lib/plans.mjs"

const STAGE = "add-local-maps"
const ROOT = repoPath("maps-to-add")
const DONE = join(ROOT, "added")
const REPORT = join(ROOT, "NOT-ADDED.txt")
const FORMATS = { ".pdf": "pdf", ".jpg": "image", ".jpeg": "image", ".png": "image", ".gif": "image", ".webp": "image" }

const README = `Put hospital maps you found yourself here, one folder per country, each file
named after its hospital:

  maps-to-add\\US\\Cedars-Sinai Medical Center.pdf
  maps-to-add\\US\\Mercy Hospital - Springfield.jpg   (add the town when the name is common)
  maps-to-add\\GB\\Royal Sussex County Hospital.pdf

PDF, JPG, PNG, GIF or WebP. The overnight run (ukusa.cmd, usa.cmd, uk.cmd,
harvest.cmd) adds them first, then builds them with everything else. Added files
move to the "added" folder. Any it could not match stay here, and NOT-ADDED.txt
says why.
`


const plain = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
const slugOf = (s) => plain(s).replace(/\s+/g, "-").slice(0, 60)

// Which hospital a file name names. The whole name written out wins outright;
// otherwise every distinctive word of a hospital's name must be in the file
// name, the longest such name wins, and a tie is settled by a town in the file
// name. Returns { row } or { why, near: [names] }.
export function hospitalForFile(fileName, rows) {
  const text = plain(fileName)
  const words = new Set(text.split(" "))
  const exact = rows.filter((r) => plain(r.name) === text || text.startsWith(`${plain(r.name)} `))
  if (exact.length === 1) return { row: exact[0] }
  const scored = rows
    .map((r) => ({ r, w: [...new Set(distinctiveWords(r.name))] }))
    .filter(({ w }) => w.length && w.every((x) => words.has(x)))
  if (!scored.length) {
    const mine = distinctiveWords(fileName)
    const near = rows
      .map((r) => ({ r, n: distinctiveWords(r.name).filter((x) => mine.includes(x)).length }))
      .filter((x) => x.n)
      .sort((a, b) => b.n - a.n)
      .slice(0, 5)
      .map((x) => x.r.name + (x.r.city ? ` (${x.r.city})` : ""))
    return { why: "no hospital of that name", near }
  }
  const most = Math.max(...scored.map((s) => s.w.length))
  let best = scored.filter((s) => s.w.length === most).map((s) => s.r)
  if (best.length > 1) {
    const inTown = best.filter((r) => r.city && text.includes(plain(r.city)))
    if (inTown.length) best = inTown
  }
  if (best.length > 1 && exact.length > 1) best = exact
  if (best.length === 1) return { row: best[0] }
  return { why: `${best.length} hospitals have that name: add the town to the file name`, near: best.slice(0, 8).map((r) => r.name + (r.city ? ` (${r.city})` : "")) }
}

function looksRight(file, format) {
  const head = readFileSync(file).subarray(0, 12)
  const ascii = head.toString("latin1")
  if (format === "pdf") return ascii.startsWith("%PDF")
  return (head[0] === 0x89 && ascii.slice(1, 4) === "PNG") || (head[0] === 0xff && head[1] === 0xd8) || ascii.startsWith("GIF8") || (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP")
}

// The trust that runs the hospital on a campus. The NHS register also lists a
// site under another trust that only has a unit there, under the hospital's own
// name (North Bristol's renal unit at "Musgrove Park Hospital", Guy's and St
// Thomas' at "Princess Royal University Hospital"); a map of the whole hospital
// belongs to the trust with the most sites on that campus.
const CAMPUS_M = 400
const metresApart = (a, b) => Math.hypot((b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180), (b.lat - a.lat) * 110540)
export function campusTrust(row, rows) {
  if (!Number.isFinite(row?.lat)) return row
  const count = new Map()
  for (const r of rows) {
    if (!r.trustCode || !Number.isFinite(r.lat) || metresApart(row, r) > CAMPUS_M) continue
    const c = count.get(r.trustCode) ?? { n: 0, trustName: r.trustName }
    c.n++
    count.set(r.trustCode, c)
  }
  const own = count.get(row.trustCode)?.n ?? 0
  let best = null
  for (const [trustCode, c] of count) if (c.n > own && (!best || c.n > best.n)) best = { trustCode, trustName: c.trustName, n: c.n }
  return best ? { ...row, trustCode: best.trustCode, trustName: best.trustName } : row
}

// NHS sites, as hospital rows: { name, city, trustCode, trustName }.
function nhsRows() {
  const doc = readJson(dataPath("nhs-sites.json"))
  return (doc?.sites ?? []).map((s) => ({ name: s.name, city: typeof s.address === "string" ? s.address.split(",").at(-1).trim() : "", trustCode: s.trustCode, trustName: s.trustName, lat: s.lat, lng: s.lng }))
}

const isMain = process.argv[1] && basename(process.argv[1]) === "add-local-maps.mjs"
if (isMain) {
  if (!existsSync(ROOT)) {
    mkdirSync(ROOT, { recursive: true })
    writeFileSync(join(ROOT, "README.txt"), README)
    console.log(`[${STAGE}] made the folder maps-to-add: put map files in maps-to-add\\<country code>\\, named after the hospital`)
    process.exit(0)
  }
  if (!existsSync(join(ROOT, "README.txt"))) writeFileSync(join(ROOT, "README.txt"), README)
  const notAdded = []
  let added = 0
  const nhsSources = readJson(dataPath("plan-sources.json"), { sources: [] })
  const nhsSlugs = new Set(nhsSources.sources.map((s) => s.slug))
  const nhsHashes = new Set(nhsSources.sources.map((s) => s.sha256).filter(Boolean))
  let nhsChanged = false
  const NHS = nhsRows()

  // Maps added earlier under a trust that only has a unit on the hospital's
  // campus: move them to the hospital's own trust, and drop their drafted
  // sheet so the next drawing step places them again.
  const redraft = new Set()
  for (const s of nhsSources.sources) {
    if (s.approvedBy !== "by-hand:maps-to-add") continue
    const row = NHS.find((r) => r.trustCode === s.trustCode && plain(r.name) === plain(s.linkText))
    const right = row && campusTrust(row, NHS)
    if (!right || right.trustCode === s.trustCode) continue
    console.log(`[${STAGE}] ${s.slug}: ${s.linkText} moved from ${s.trustName} to ${right.trustName}, the trust that runs it`)
    s.trustCode = right.trustCode
    s.trustName = right.trustName
    redraft.add(s.slug)
    nhsChanged = true
  }
  if (redraft.size) {
    const sheetsPath = dataPath("mapped-sites.json")
    const sheetsDoc = readJson(sheetsPath)
    if (sheetsDoc?.sheets) {
      sheetsDoc.sheets = sheetsDoc.sheets.filter((x) => !redraft.has(x.slug))
      writeJson(sheetsPath, sheetsDoc)
    }
  }

  for (const dir of readdirSync(ROOT).filter((d) => /^[A-Za-z]{2}$/.test(d) && statSync(join(ROOT, d)).isDirectory())) {
    const cc = dir.toUpperCase()
    const files = readdirSync(join(ROOT, dir)).filter((f) => FORMATS[extname(f).toLowerCase()])
    if (!files.length) continue
    const listFile = dataPath("world", "hospitals", `${cc}.json`)
    const worldRows = existsSync(listFile) ? JSON.parse(readFileSync(listFile, "utf8")).hospitals ?? [] : []
    const sourcesPath = dataPath("world", `plan-sources-${cc.toLowerCase()}.json`)
    const worldSources = readJson(sourcesPath, { sources: [] })
    worldSources.sources ??= []
    const worldSlugs = new Set(worldSources.sources.map((s) => s.slug))
    const worldHashes = new Set(worldSources.sources.map((s) => s.sha256).filter(Boolean))
    let worldChanged = false

    for (const f of files) {
      const path = join(ROOT, dir, f)
      const format = FORMATS[extname(f).toLowerCase()]
      const name = f.slice(0, -extname(f).length)
      const fail = (why, near = []) => notAdded.push({ file: `${dir}\\${f}`, why, near })
      if (!looksRight(path, format)) { fail(`not a real ${format === "pdf" ? "PDF" : "picture"} file`); continue }
      const buf = readFileSync(path)
      const sha256 = createHash("sha256").update(buf).digest("hex")
      const ext = extname(f).toLowerCase().replace(".jpeg", ".jpg")
      const done = () => {
        mkdirSync(join(DONE, dir), { recursive: true })
        renameSync(path, join(DONE, dir, f))
        added++
      }

      // A UK file: an NHS hospital first (the NHS pipeline), else one of the
      // others (the world pipeline, like any other country).
      if (cc === "GB" && NHS.length) {
        const hit = hospitalForFile(name, NHS)
        if (hit.row) hit.row = campusTrust(hit.row, NHS)
        if (hit.row) {
          if (nhsHashes.has(sha256)) { console.log(`[${STAGE}] ${f}: already added`); done(); added--; continue }
          let slug = `${slugOf(hit.row.name)}-by-hand`
          for (let n = 2; nhsSlugs.has(slug); n++) slug = `${slugOf(hit.row.name)}-by-hand-${n}`
          nhsSlugs.add(slug)
          nhsHashes.add(sha256)
          const file = `map/auto/${slug}${ext}`
          mkdirSync(repoPath("map", "auto"), { recursive: true })
          copyFileSync(path, repoPath(file))
          nhsSources.sources.push({
            slug, file, url: null, sha256, trustCode: hit.row.trustCode, trustName: hit.row.trustName,
            linkText: hit.row.name, kind: "site-map", format, approvedAt: new Date().toISOString(), approvedBy: "by-hand:maps-to-add",
          })
          nhsChanged = true
          console.log(`[${STAGE}] ${dir}\\${f} -> NHS: ${hit.row.name} (${hit.row.trustName})`)
          done()
          continue
        }
      }
      if (!worldRows.length) { fail(`no hospital list for ${cc} yet: run harvest.cmd ${cc} once first`); continue }
      const hit = hospitalForFile(name, worldRows)
      if (!hit.row) { fail(hit.why, hit.near); continue }
      if (worldHashes.has(sha256)) { console.log(`[${STAGE}] ${f}: already added`); done(); added--; continue }
      let slug = `${slugOf(hit.row.name)}-by-hand`
      for (let n = 2; worldSlugs.has(slug); n++) slug = `${slugOf(hit.row.name)}-by-hand-${n}`
      worldSlugs.add(slug)
      worldHashes.add(sha256)
      const file = `map/world/auto/${cc.toLowerCase()}/${slug}${ext}`
      mkdirSync(repoPath("map", "world", "auto", cc.toLowerCase()), { recursive: true })
      copyFileSync(path, repoPath(file))
      worldSources.sources.push({
        slug, file, format, url: null, sha256, bytes: buf.length, hospitalCode: hit.row.id, hospitalName: hit.row.name, countryCode: cc,
        linkText: hit.row.name, kind: "site-map", approvedAt: new Date().toISOString(), approvedBy: "by-hand:maps-to-add",
      })
      worldChanged = true
      console.log(`[${STAGE}] ${dir}\\${f} -> ${hit.row.name}${hit.row.city ? ` (${hit.row.city})` : ""}`)
      done()
    }
    if (worldChanged) writeJson(sourcesPath, worldSources)
  }
  if (nhsChanged) writeJson(dataPath("plan-sources.json"), nhsSources)

  const loose = readdirSync(ROOT).filter((f) => FORMATS[extname(f).toLowerCase()])
  for (const f of loose) notAdded.push({ file: f, why: "not in a country folder: move it to maps-to-add\\US, maps-to-add\\GB, …", near: [] })
  const lines = notAdded.map((n) => `${n.file}\n    ${n.why}${n.near.length ? `\n    closest: ${n.near.join("; ")}` : ""}`)
  writeFileSync(REPORT, notAdded.length ? `Not added (rename the file and run again):\n\n${lines.join("\n\n")}\n` : "Every map in this folder was added.\n")
  console.log(`[${STAGE}] ${added} map(s) added${notAdded.length ? `; ${notAdded.length} not added, see maps-to-add\\NOT-ADDED.txt` : ""}`)
}
