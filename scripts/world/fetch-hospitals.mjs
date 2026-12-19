// Stage 1 — every named hospital in each country, from OpenStreetMap.
//
// Writes data/world/hospitals/<CC>.json, one file per ISO 3166-1 country, and
// data/world/countries.json with each country's name. The app shows a visitor
// the hospitals of the country they are in (src/lib/countries.ts), so the data
// is split the same way the app reads it.
//
// The UK is skipped unless asked for (--countries GB --skip none, for the
// hospitals outside the NHS register: scripts/world/uk-non-nhs.mjs): its NHS
// hospitals come from the NHS Organisation Data Service
// (scripts/nhs/), which is authoritative and already reconciled with the
// mapped venues.
//
// Run: node scripts/world/fetch-hospitals.mjs [--countries LU,DE] [--skip GB] [--reuse-days N]
// --reuse-days keeps a country's file when it was fetched within N days, so a
// run that only changes a later stage does not spend half an hour here.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "fs"
import { overpass, pointOf, osmId, AREA_PROBE, splitCounts } from "./lib/overpass.mjs"

const OUT = "data/world/hospitals"
const arg = (name) => {
  const i = process.argv.indexOf(name)
  return i > -1 ? process.argv[i + 1] : null
}
const only = arg("--countries")?.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean)
const skip = new Set((arg("--skip") ?? "GB").split(",").map((s) => s.trim().toUpperCase()))
const reuseDays = Number(arg("--reuse-days") ?? 0)
const LIST_VERSION = 2
const fresh = (file) => {
  if (!reuseDays || !existsSync(file)) return false
  try {
    const doc = JSON.parse(readFileSync(file, "utf8"))
    // A list from before the Wikidata ids were kept is fetched again.
    // An empty list is asked for again: it is more often a server that had
    // no data than a country with no hospitals.
    return !!doc.generatedAt && (doc.hospitals?.length ?? 0) > 0 && (doc.listVersion ?? 1) >= LIST_VERSION && Date.now() - Date.parse(doc.generatedAt) < reuseDays * 86_400_000
  } catch {
    return false
  }
}

mkdirSync(OUT, { recursive: true })

// The country list comes from OSM too: every national boundary with an ISO
// code. Territories with their own code (Jersey, Puerto Rico…) are included,
// because a visitor there expects that territory's hospitals. A few carry
// their code one level down, inside the country they belong to (Hong Kong and
// Macau are admin_level 3 within China, Puerto Rico 4 within the US), so levels 3
// and 4 are asked for too; a code
// found at both levels uses the national one.
const levelOf = {}
async function countries() {
  const els = await overpass(`[out:json][timeout:180];
relation["boundary"="administrative"]["admin_level"~"^[234]$"]["ISO3166-1"~"^[A-Z]{2}$"];
out tags;`)
  const byCode = {}
  for (const el of els.sort((a, b) => Number(a.tags.admin_level) - Number(b.tags.admin_level))) {
    const code = el.tags["ISO3166-1"]
    const name = el.tags["name:en"] || el.tags.int_name || el.tags.name
    if (!byCode[code]) {
      byCode[code] = name
      levelOf[code] = el.tags.admin_level
    }
  }
  return byCode
}

const r5 = (n) => Number(n.toFixed(5))

function hospitalRow(el) {
  const t = el.tags ?? {}
  const p = pointOf(el)
  if (!p) return null
  const name = (t["name:en"] && !t.name ? t["name:en"] : t.name)?.trim()
  if (!name) return null
  // Clinics tagged amenity=hospital by mistake are common; a hospital with
  // healthcare=clinic or a "clinic" name is left out rather than shown as one.
  if (t.healthcare === "clinic" || t.healthcare === "doctor") return null
  const city = t["addr:city"] || t["addr:town"] || t["addr:village"] || t["addr:suburb"] || ""
  const row = { id: `osm-${osmId(el)}`, name, lat: r5(p.lat), lng: r5(p.lng) }
  if (city) row.city = city
  if (t.operator && t.operator !== name) row.operator = t.operator
  if (t["addr:street"]) row.street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ")
  if (t["addr:postcode"]) row.postcode = t["addr:postcode"]
  // The hospital's website, for scripts/world/discover-plans.mjs to look on for
  // the maps it publishes. Mappers record it under three tags, sometimes
  // several addresses separated by ";": the first is kept.
  const website = String(t.website || t["contact:website"] || t.url || "").split(";")[0].trim()
  if (website) row.website = website
  if (t.emergency === "yes") row.emergency = true
  // Wikidata ids, for scripts/world/add-websites.mjs to look up the hospital's
  // website, and its health system's, where OpenStreetMap has none.
  if (/^Q\d+$/.test(t.wikidata ?? "")) row.wikidata = t.wikidata
  const org = [t["operator:wikidata"], t["brand:wikidata"]].flatMap((v) => String(v ?? "").split(";")).map((v) => v.trim()).filter((v) => /^Q\d+$/.test(v))
  if (org.length) row.operatorWikidata = [...new Set(org)]
  if (el.bounds) row.bbox = [r5(el.bounds.minlat), r5(el.bounds.minlon), r5(el.bounds.maxlat), r5(el.bounds.maxlon)]
  return row
}

const all = await countries()
writeFileSync("data/world/countries.json", JSON.stringify(Object.fromEntries(Object.entries(all).sort()), null, 1) + "\n")
const codes = Object.keys(all).sort().filter((c) => !skip.has(c) && (!only || only.includes(c)))
console.log(`${Object.keys(all).length} countries in OSM; fetching ${codes.length}`)

let total = 0
let reused = 0
const failed = []
for (const code of codes) {
  if (fresh(`${OUT}/${code}.json`)) {
    reused++
    total += JSON.parse(readFileSync(`${OUT}/${code}.json`, "utf8")).hospitals.length
    continue
  }
  // The hospitals of the last list, if any: a server that finds none where
  // there were some has lost its data, not the country its hospitals.
  let before = 0
  try {
    before = JSON.parse(readFileSync(`${OUT}/${code}.json`, "utf8")).hospitals.length
  } catch {}
  try {
    // A server with no area data, or none for this country, answers with an
    // empty list and no error (Japan, "0 hospitals", from a mirror whose
    // database was broken). The probe and the country's own area are counted
    // in the same request, and such an answer is refused so the next server
    // is asked.
    const answer = await overpass(`[out:json][timeout:600];
${AREA_PROBE}
area["ISO3166-1"="${code}"]["admin_level"="${levelOf[code] ?? "2"}"]->.c;
.c out count;
(
  nwr(area.c)["amenity"="hospital"]["name"];
  nwr(area.c)["healthcare"="hospital"]["name"];
);
out tags center bb qt;`, {
      validate: (elements, host) => {
        const { counts, elements: found } = splitCounts(elements)
        const [probe, area] = counts
        if (!probe || !area) throw new Error(`${host}: the answer carries no counts`)
        if (!((probe.areas || probe.total) > 0)) throw new Error(`${host} has no area data: it does not know Luxembourg`)
        if (!((area.areas || area.total) > 0)) throw new Error(`${host} has no area for ${code}`)
        if (before >= 10 && found.length === 0) throw new Error(`${host} found no hospitals in ${code}, where ${before} were before`)
      },
    })
    const els = splitCounts(answer).elements
    const seen = new Set()
    const rows = []
    for (const el of els) {
      const row = hospitalRow(el)
      if (!row || seen.has(row.id)) continue
      seen.add(row.id)
      rows.push(row)
    }
    // A hospital mapped as both a site outline and a building, or as a point
    // inside its own outline, appears twice under the same name; keep the one
    // with an outline.
    rows.sort((a, b) => (b.bbox ? 1 : 0) - (a.bbox ? 1 : 0))
    const kept = []
    for (const r of rows) {
      const dup = kept.find((k) => k.name.toLowerCase() === r.name.toLowerCase() && Math.abs(k.lat - r.lat) < 0.004 && Math.abs(k.lng - r.lng) < 0.006)
      if (!dup) kept.push(r)
    }
    kept.sort((a, b) => a.name.localeCompare(b.name))
    writeFileSync(`${OUT}/${code}.json`, JSON.stringify({ country: code, name: all[code], generatedAt: new Date().toISOString(), listVersion: LIST_VERSION, hospitals: kept }) + "\n")
    total += kept.length
    console.log(`${code} ${all[code]}: ${kept.length} hospitals`)
  } catch (err) {
    failed.push(code)
    console.warn(`${code}: failed (${String(err.message ?? err).slice(0, 120)})`)
    // Keep the previous run's file rather than losing the country.
    if (!existsSync(`${OUT}/${code}.json`)) continue
    console.warn(`${code}: keeping the previous data`)
  }
}
console.log(`\n${total} hospitals across ${codes.length - failed.length} countries${reused ? ` (${reused} reused from the last ${reuseDays} days)` : ""}${failed.length ? `; failed: ${failed.join(", ")}` : ""}`)
if (failed.length > codes.length / 2) process.exit(1)
