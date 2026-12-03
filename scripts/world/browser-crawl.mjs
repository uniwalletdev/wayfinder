// Search again, in a real browser, the hospital websites that refused the
// plain crawl.
//
// discover-plans.mjs records each website's outcome in
// data/world/plan-candidates.json. "bot-challenge" means the site answered
// with a "checking your browser" page; many "failed" sites are the same
// firewall answering 403 or dropping the connection. Loaded in Chromium
// (scripts/nhs/lib/browser.mjs), most of those serve their pages normally, and
// this runs the same crawl over them (lib/crawl-site.mjs: robots.txt, sitemap,
// the pages most likely to hold a map, two hops deep) with the browser doing
// the fetching. What it finds is added to the same candidates list, attributed
// to hospitals the same way, for the usual next steps (attribute-shared.mjs,
// site-plans/more-maps.mjs).
//
// Each website is tried in the browser once (browserTried records it); one
// that now works is recorded as "ok", so later runs leave it alone. A site that
// still demands a human from a real browser is skipped.
//
// Run: node scripts/world/browser-crawl.mjs --countries US [--limit N] [--hidden] [--again]
import { readFileSync, existsSync } from "fs"
import { crawlSite } from "../nhs/lib/crawl-site.mjs"
import { primeRobots } from "../nhs/lib/robots.mjs"
import { canonicalUrl } from "../nhs/lib/discovery-match.mjs"
import { readJson, writeJson, repoPath, log } from "../nhs/lib/paths.mjs"
import { sitesOf, candidateFrom, sortCandidates } from "./lib/plans.mjs"
import { openBrowser, closeBrowser, browserHtml, browserText } from "../nhs/lib/browser.mjs"

const STAGE = "browser-crawl"
process.on("uncaughtException", (err) => console.error(`[${STAGE}] uncaught exception, continuing: ${err?.stack || err}`))
process.on("unhandledRejection", (err) => console.error(`[${STAGE}] unhandled rejection, continuing: ${err?.stack || err}`))

const arg = (name, def) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : def)
const COUNTRIES = (arg("--countries", "") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean)
const LIMIT = Number(arg("--limit", Infinity))
const AGAIN = process.argv.includes("--again")
// A person reads a page before clicking the next link.
const PAUSE_MS = 4000
const OUT = repoPath("data", "world", "plan-candidates.json")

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
doc.browserTried ??= {}

const sites = []
for (const cc of COUNTRIES) {
  const file = repoPath("data", "world", "hospitals", `${cc}.json`)
  if (!existsSync(file)) continue
  const rows = JSON.parse(readFileSync(file, "utf8")).hospitals ?? []
  for (const site of sitesOf(rows)) sites.push({ ...site, country: cc })
}
const blocked = sites.filter((s) => ["bot-challenge", "failed"].includes(doc.crawled[s.origin]) && (AGAIN || !doc.browserTried[s.origin]))
const todo = blocked.slice(0, LIMIT === Infinity ? undefined : LIMIT)
log(STAGE, `${blocked.length} website(s) in ${COUNTRIES.join(",")} refused the plain search; trying ${todo.length} in a real browser`)
if (!todo.length) process.exit(0)

try {
  await openBrowser()
} catch (err) {
  console.error(`[${STAGE}] ${err.message}`)
  process.exit(1)
}

const have = new Set(doc.candidates.map((c) => canonicalUrl(c.url)))
let opened = 0, stillBlocked = 0, failed = 0, found = 0, done = 0

function save() {
  doc.candidates = sortCandidates(doc.candidates)
  doc.count = doc.candidates.length
  writeJson(OUT, doc)
}

for (const site of todo) {
  const who = site.hospitals.length === 1 ? site.hospitals[0].name : `${site.origin} (${site.hospitals.length} hospitals)`
  // robots.txt through the browser too: a site that refuses plain requests
  // refuses its robots.txt the same way, and that must not read as "no rules".
  primeRobots(site.origin, await browserText(`${site.origin}/robots.txt`))
  const result = await crawlSite(site.origin, {
    seeds: site.seeds,
    label: site.origin,
    log: (m) => log(STAGE, m),
    minPauseMs: PAUSE_MS,
    fetchHtml: browserHtml,
    fetchText: browserText,
  })
  done++
  doc.browserTried[site.origin] = result.outcome
  let added = 0
  for (const d of result.documents) {
    const c = candidateFrom(d, site, site.country)
    const key = canonicalUrl(c.url)
    if (have.has(key)) continue
    have.add(key)
    c.foundBy = "browser"
    doc.candidates.push(c)
    added++
  }
  found += added
  if (result.outcome === "ok") {
    opened++
    doc.crawled[site.origin] = "ok"
  } else if (/bot challenge/i.test(result.error ?? "")) stillBlocked++
  else failed++
  log(STAGE, `[${done}/${todo.length}] ${who} — ${result.outcome === "ok" ? `opened, ${added} new map document(s)` : `still refused (${String(result.error ?? result.note ?? result.outcome).slice(0, 80)})`}`)
  if (done % 10 === 0) {
    save()
    log(STAGE, `  … saved (${opened} opened, ${found} new map documents so far)`)
  }
}

save()
await closeBrowser()
log(STAGE, `done: ${opened} of ${todo.length} website(s) opened in a real browser, ${found} new map document(s); ${stillBlocked} still ask for a human, ${failed} unreachable`)
log(STAGE, `next: node scripts/world/attribute-shared.mjs --countries ${COUNTRIES.join(",")}, then node scripts/world/site-plans/more-maps.mjs --countries ${COUNTRIES.join(",")}`)

// Open connections (keep-alive sockets, the OCR reader, the browser) can keep
// Node running after the work is done, and the overnight script waits for it to
// exit: end here.
process.exit(process.exitCode ?? 0)
