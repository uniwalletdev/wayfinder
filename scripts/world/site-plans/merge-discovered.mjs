// Bring the documents the full-site crawl found (scripts/world/discover-plans.mjs
// -> data/world/plan-candidates.json) into this pipeline's per-country lists
// (data/world/plan-candidates-<cc>.json), so approve.mjs can consider them too.
//
// Only documents attributed to one hospital are taken. A document the crawl
// found on a shared health-system site without naming a hospital is left out:
// guessing its hospital is how a sister hospital's map ends up on the wrong one.
//
// Run: node scripts/world/site-plans/merge-discovered.mjs --countries US,CA
import { existsSync } from "fs"
import { canonicalUrl } from "../../nhs/lib/discovery-match.mjs"
import { dataPath, readJson, writeJson, log } from "../../nhs/lib/paths.mjs"
import { countriesFromArgs } from "./lib.mjs"

const STAGE = "site-plans-merge"
const COUNTRIES = countriesFromArgs()
const source = dataPath("world", "plan-candidates.json")
if (!existsSync(source)) {
  log(STAGE, "no data/world/plan-candidates.json: run node scripts/world/discover-plans.mjs first")
  process.exit(0)
}
const discovered = readJson(source, { candidates: [] }).candidates ?? []

for (const cc of COUNTRIES) {
  const path = dataPath("world", `plan-candidates-${cc.toLowerCase()}.json`)
  const doc = readJson(path, { countryCode: cc, candidates: [] })
  doc.candidates ??= []
  const have = new Set(doc.candidates.map((c) => canonicalUrl(c.url)))
  let added = 0
  let unattributed = 0
  for (const c of discovered) {
    if (c.country !== cc || !c.url) continue
    if (!c.hospitalId) { unattributed++; continue }
    const key = canonicalUrl(c.url)
    if (have.has(key)) continue
    have.add(key)
    doc.candidates.push({
      hospitalCode: c.hospitalId,
      hospitalName: c.hospitalName,
      countryCode: cc,
      website: c.website,
      url: c.url,
      linkText: (c.linkText ?? "").slice(0, 200),
      kind: c.kind,
      confidence: c.confidence,
      format: c.format,
      from: "discover-plans",
    })
    added++
  }
  doc.count = doc.candidates.length
  writeJson(path, doc)
  log(STAGE, `${cc}: added ${added} document(s) from the full-site crawl; ${unattributed} left out (not attributed to one hospital); list now ${doc.count}`)
}
