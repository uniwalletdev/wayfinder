// Map files from hospital websites that still refuse the search, from the
// Internet Archive's saved copies (web.archive.org).
//
// Some sites refuse plain requests and a real browser alike (discover-plans
// and browser-crawl record them as "failed" or "bot-challenge"). The Wayback
// Machine has often saved their map PDFs and pictures already. For each such
// site this asks the archive's index for every PDF and picture it holds from
// that site since 2019 (lib/wayback.mjs), keeps those whose file name reads as
// a map (the same classifier the crawl uses), and adds them to
// data/world/plan-candidates.json with the archived copy's address, attributed
// to the site's hospitals the usual way. Nothing is fetched from the hospital's
// own server. The usual next steps take it from there; each such candidate
// records foundBy: "archive" and archivedOn, so the review can see its date.
//
// Robots-blocked sites are left alone: the site asked not to be searched.
// Each site is asked about once (archiveTried); --again asks again.
// --all also asks about sites that opened but where the search found nothing.
//
// Run: node scripts/world/wayback-maps.mjs --countries US [--limit N] [--since 2019] [--all] [--again]
import { readFileSync, existsSync, readdirSync } from "fs"
import { fetchRetry } from "../nhs/lib/net.mjs"
import { classifyDocument, canonicalUrl } from "../nhs/lib/discovery-match.mjs"
import { readJson, writeJson, repoPath, log } from "../nhs/lib/paths.mjs"
import { sitesOf, candidateFrom, sortCandidates } from "./lib/plans.mjs"
import { cdxQuery, latestCopies, archivedUrl, unarchived, textFromFileName, dayOf } from "./lib/wayback.mjs"

const STAGE = "wayback-maps"
process.on("uncaughtException", (err) => console.error(`[${STAGE}] uncaught exception, continuing: ${err?.stack || err}`))
process.on("unhandledRejection", (err) => console.error(`[${STAGE}] unhandled rejection, continuing: ${err?.stack || err}`))

const arg = (name, def) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : def)
const asked = (arg("--countries", "") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean)
const LIMIT = Number(arg("--limit", Infinity))
const SINCE = Number(arg("--since", 2019))
const AGAIN = process.argv.includes("--again")
const ALL_SITES = process.argv.includes("--all")
// The archive asks for gentle use of its index.
const PAUSE_MS = 2500
// A picture under 30 KB is a thumbnail or an icon; a file over 60 MB is not a map.
const MIN_IMAGE = 30 * 1024
const MAX_BYTES = 60 * 1024 * 1024
const OUT = repoPath("data", "world", "plan-candidates.json")
const DIR = repoPath("data", "world", "hospitals")

const available = existsSync(DIR) ? readdirSync(DIR).filter((f) => /^[A-Z]{2}\.json$/.test(f)).map((f) => f.slice(0, 2)) : []
const COUNTRIES = asked.includes("ALL") ? available.filter((c) => c !== "GB") : asked
if (!COUNTRIES.length) {
  console.error("Say which countries: --countries US")
  process.exit(1)
}
const doc = readJson(OUT)
if (!doc?.candidates) {
  console.error("No data/world/plan-candidates.json: run node scripts/world/discover-plans.mjs first.")
  process.exit(1)
}
doc.crawled ??= {}
doc.archiveTried ??= {}

const sites = []
for (const cc of COUNTRIES) {
  const file = `${DIR}/${cc}.json`
  if (!existsSync(file)) continue
  for (const site of sitesOf(JSON.parse(readFileSync(file, "utf8")).hospitals ?? [])) sites.push({ ...site, country: cc })
}
const withCandidates = new Set(doc.candidates.map((c) => c.website))
const wanted = (s) => {
  const outcome = doc.crawled[s.origin]
  if (outcome === "robots-blocked") return false
  if (["failed", "bot-challenge"].includes(outcome)) return true
  return ALL_SITES && outcome === "ok" && !withCandidates.has(s.origin)
}
const due = sites.filter((s) => wanted(s) && (AGAIN || !doc.archiveTried[s.origin]))
const todo = due.slice(0, LIMIT === Infinity ? undefined : LIMIT)
log(STAGE, `${due.length} website(s) in ${COUNTRIES.join(",")} to look up in the Internet Archive; asking about ${todo.length}`)
if (!todo.length) process.exit(0)

const have = new Set(doc.candidates.flatMap((c) => [canonicalUrl(c.url), canonicalUrl(unarchived(c.url))]))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function save() {
  doc.candidates = sortCandidates(doc.candidates)
  doc.count = doc.candidates.length
  writeJson(OUT, doc)
}

let done = 0, found = 0, sitesWithMaps = 0, unanswered = 0
for (const site of todo) {
  const host = new URL(site.origin).hostname.replace(/^www\./i, "")
  const who = site.hospitals.length === 1 ? site.hospitals[0].name : `${host} (${site.hospitals.length} hospitals)`
  let copies = []
  try {
    const res = await fetchRetry(cdxQuery(host, { from: SINCE }), {}, { retries: 3, baseMs: 5000, timeoutMs: 90_000 })
    const text = await res.text()
    copies = latestCopies(text.trim() ? JSON.parse(text) : [])
    doc.archiveTried[site.origin] = "ok"
  } catch (err) {
    unanswered++
    doc.archiveTried[site.origin] = "failed"
    log(STAGE, `[${done + 1}/${todo.length}] ${who} — the archive did not answer (${String(err.message).slice(0, 80)})`)
    done++
    await sleep(PAUSE_MS)
    continue
  }
  let added = 0
  for (const copy of copies) {
    if (copy.bytes && (copy.bytes > MAX_BYTES || (/^image\//.test(copy.mimetype) && copy.bytes < MIN_IMAGE))) continue
    const linkText = textFromFileName(copy.original)
    const signal = classifyDocument(linkText, copy.original)
    if (!signal || !["floor-plan", "site-map", "directory"].includes(signal.kind)) continue
    if (have.has(canonicalUrl(copy.original))) continue
    const url = archivedUrl(copy.timestamp, copy.original)
    have.add(canonicalUrl(copy.original))
    have.add(canonicalUrl(url))
    // Attributed by the hospital's own address, as if it had been found there.
    const c = candidateFrom({ url: copy.original, linkText, ...signal }, site, site.country)
    c.url = url
    c.originalUrl = copy.original
    c.foundBy = "archive"
    c.archivedOn = dayOf(copy.timestamp)
    doc.candidates.push(c)
    added++
  }
  done++
  found += added
  if (added) sitesWithMaps++
  log(STAGE, `[${done}/${todo.length}] ${who} — ${copies.length} saved PDF(s)/picture(s), ${added} look like map(s)`)
  if (done % 10 === 0) {
    save()
    log(STAGE, `  … saved (${found} map document(s) from the archive so far)`)
  }
  await sleep(PAUSE_MS)
}
save()
log(STAGE, `done: ${found} map document(s) from the Internet Archive for ${sitesWithMaps} of ${todo.length} website(s); ${unanswered} not answered (try again with --again)`)
log(STAGE, `next: node scripts/world/attribute-shared.mjs --countries ${COUNTRIES.join(",")}, then node scripts/world/site-plans/more-maps.mjs --countries ${COUNTRIES.join(",")}`)

// Open connections (keep-alive sockets, the OCR reader, the browser) can keep
// Node running after the work is done, and the overnight script waits for it to
// exit: end here.
process.exit(process.exitCode ?? 0)
