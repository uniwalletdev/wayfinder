// UK maps found on NHS trust websites go to the NHS pipeline, under the right
// hospital, not to whichever non-NHS hospital happened to be listed there.
//
// The UK part of the world search (uk.ps1 stage 6) lists only the hospitals
// the NHS register does not have (uk-non-nhs.mjs), but it searches whatever
// websites those hospitals record, and a private unit or clinic often records
// its NHS trust's site. Every map on that site was then given to the clinic:
// Musgrove Park Hospital's map built as "Dene Barton Community Hospital",
// PRUH's as "Beckenham Beacon". lib/plans.mjs no longer does that for new
// finds; this puts right what was already found, and every run after:
//
//   1. a UK candidate on an English trust's site (*.nhs.uk) that was given to
//      a hospital its link and address do not name is un-given;
//   2. every such map that names no listed hospital is handed to the NHS
//      pipeline: data/nhs-handover-maps.json, with the trust whose website it
//      is on (data/trust-websites.json and its overrides), which
//      scripts/nhs/discover-plans.mjs merges like a map found by hand. The NHS
//      stages then work out which of the trust's hospitals it is, build it, and
//      list it for review as an NHS map;
//   3. what the world side already built from them is withdrawn: their
//      approved sources, drafted sheets and built venues, so 6f rebuilds each
//      of those hospitals from its own maps only (County Hospital without
//      Royal Stoke's floors).
//
// Nothing is turned down: the maps move to the right place.
//
// Run: node scripts/world/uk-nhs-handover.mjs   (uk.ps1 runs it before the NHS
// stages and again after the UK search)
import { existsSync, rmSync } from "fs"
import { readJson, writeJson, dataPath, repoPath, log } from "../nhs/lib/paths.mjs"
import { canonicalUrl } from "../nhs/lib/discovery-match.mjs"
import { attribute } from "./lib/plans.mjs"
import { unarchived } from "./lib/wayback.mjs"
import { venueIdFor } from "./site-plans/lib.mjs"

const STAGE = "uk-nhs-handover"
const hostOf = (url) => {
  try {
    return new URL(unarchived(url)).hostname.toLowerCase().replace(/^www\./, "")
  } catch {
    return ""
  }
}
const onTrustSite = (c) => /\.nhs\.uk$/.test(hostOf(c.website ?? c.url))

// Trust by website host: data/trust-websites.json (ODS) and the overrides.
const byHost = new Map()
for (const [code, site] of Object.entries(readJson(dataPath("trust-websites.json"), {}))) if (site) byHost.set(hostOf(site), code)
for (const [code, o] of Object.entries(readJson(dataPath("trust-website-overrides.json"), { overrides: {} }).overrides ?? {})) {
  for (const site of o.websites ?? []) byHost.set(hostOf(site), code)
}
const trustNames = new Map()
for (const s of readJson(dataPath("nhs-sites.json"), { sites: [] }).sites ?? []) if (s.trustCode && !trustNames.has(s.trustCode)) trustNames.set(s.trustCode, s.trustName)
const trustFor = (c) => {
  for (const h of [hostOf(c.website ?? ""), hostOf(c.url)]) {
    for (let parts = h.split("."); parts.length >= 3; parts = parts.slice(1)) {
      const code = byHost.get(parts.join("."))
      if (code) return code
    }
  }
  return null
}

const OUT = dataPath("world", "plan-candidates.json")
const doc = readJson(OUT)
if (!doc?.candidates) {
  log(STAGE, "no data/world/plan-candidates.json yet: nothing to hand over")
  process.exit(0)
}

// 1. Un-give the maps a trust site's one listed hospital was given by default.
const withdrawn = new Set()
let ungiven = 0
for (const c of doc.candidates) {
  if (c.country !== "GB" || !c.hospitalId || !onTrustSite(c) || c.attributedBy === "document-text" || c.addedByHand) continue
  const named = attribute([{ id: c.hospitalId, name: c.hospitalName }, { id: null, name: "" }], c.linkText ?? "", unarchived(c.url))
  if (named?.id) continue
  withdrawn.add(canonicalUrl(c.url))
  c.siteHospitals ??= [{ id: c.hospitalId, name: c.hospitalName }]
  c.ungivenFrom = c.hospitalName
  c.hospitalId = null
  c.hospitalName = null
  ungiven++
}

// 2. Hand the trust-site maps that name no listed hospital to the NHS pipeline.
const HANDOVER = dataPath("nhs-handover-maps.json")
const handover = readJson(HANDOVER, { maps: [] })
const have = new Set(handover.maps.map((m) => canonicalUrl(m.url)))
let handed = 0, noTrust = 0
for (const c of doc.candidates) {
  if (c.country !== "GB" || c.hospitalId || !onTrustSite(c)) continue
  if (!["floor-plan", "site-map"].includes(c.kind)) continue
  const key = canonicalUrl(c.url)
  if (have.has(key)) continue
  const trustCode = trustFor(c)
  if (!trustCode) { noTrust++; continue }
  have.add(key)
  handover.maps.push({
    trustCode,
    trustName: trustNames.get(trustCode) ?? null,
    url: c.url,
    linkText: c.linkText ?? "",
    note: `Found by the UK search on ${hostOf(c.website ?? c.url)}${c.ungivenFrom ? `; first built by mistake as ${c.ungivenFrom}` : ""}.`,
  })
  handed++
}
handover.description =
  "Maps on English NHS trust websites found by the UK part of the world search (scripts/world/uk-nhs-handover.mjs), handed to the NHS pipeline. scripts/nhs/discover-plans.mjs merges them like data/known-maps.json; approve-plans applies its usual rules. Written by a script: edit data/known-maps.json for maps added by hand."
writeJson(HANDOVER, handover)
writeJson(OUT, doc)

// 3. Withdraw what the world side built from the un-given maps.
let sources = 0, sheets = 0, venues = 0
if (withdrawn.size) {
  const sourcesPath = dataPath("world", "plan-sources-gb.json")
  const sourcesDoc = readJson(sourcesPath, { sources: [] })
  const gone = sourcesDoc.sources.filter((s) => s.url && withdrawn.has(canonicalUrl(s.url)))
  const hospitals = new Set(gone.map((s) => s.hospitalCode))
  const slugs = new Set(gone.map((s) => `${s.slug}-gb`))
  sourcesDoc.sources = sourcesDoc.sources.filter((s) => !gone.includes(s))
  sources = gone.length
  writeJson(sourcesPath, sourcesDoc)

  const listPath = dataPath("world", "plan-candidates-gb.json")
  const list = readJson(listPath)
  if (list?.candidates) {
    list.candidates = list.candidates.filter((c) => !withdrawn.has(canonicalUrl(c.url)))
    list.count = list.candidates.length
    writeJson(listPath, list)
  }

  // Drafted sheets: the withdrawn ones, and any floor group of an affected
  // hospital (rebuilt from its own floors by the next draft).
  const sheetsPath = dataPath("world", "mapped-sites.json")
  const sheetsDoc = readJson(sheetsPath, { sheets: [] })
  const before = sheetsDoc.sheets.length
  sheetsDoc.sheets = sheetsDoc.sheets.filter((s) => !slugs.has(s.slug) && !(s.floors && hospitals.has(s.hospitalCode)))
  sheets = before - sheetsDoc.sheets.length
  writeJson(sheetsPath, sheetsDoc)

  // Built venues of the affected hospitals: 6f writes them again from the maps
  // that are really theirs, or not at all.
  for (const code of hospitals) {
    const id = venueIdFor("GB", code)
    const file = repoPath("public", "world", "venues", `${id}.json`)
    if (existsSync(file)) { rmSync(file); venues++ }
    rmSync(repoPath("public", "floorplans", "osm", id), { recursive: true, force: true })
  }
}

log(STAGE, `${ungiven} map(s) taken back from a hospital they do not name; ${handed} handed to the NHS pipeline (data/nhs-handover-maps.json, ${handover.maps.length} in all)${noTrust ? `; ${noTrust} on an NHS site no trust records` : ""}`)
if (withdrawn.size) log(STAGE, `withdrawn from the UK world build: ${sources} source(s), ${sheets} sheet(s), ${venues} venue(s); the next build (more-maps --countries GB) makes them again from their own maps`)
