// Fill in the hospital websites OpenStreetMap does not have, from Wikidata.
//
// The map search (discover-plans.mjs) can only look on a website it knows,
// and OpenStreetMap records one for only some hospitals. For each country this
// asks Wikidata for its hospitals, their official websites and the websites of
// the health systems that run them; matches each to the OpenStreetMap hospital
// it is (by Wikidata id, else by name and position: lib/sources.mjs); and adds
// to data/world/hospitals/<CC>.json:
//   - the hospital's own website, where OpenStreetMap has none;
//   - its health system's website as one more to search (moreWebsites), from
//     Wikidata's operator / parent organisation, or from the operator:wikidata
//     and brand:wikidata OpenStreetMap records.
// Each added website records where it came from (websiteFrom / from). Nothing
// already in the list is changed or removed, so it is safe to run every time.
//
// Wikidata's answers are kept for 30 days in data/world/wikidata/<CC>.json, so
// a re-run (and the UK list, rebuilt each run by uk-non-nhs.mjs) reads them
// from disk.
//
// Run: node scripts/world/add-websites.mjs --countries US[,CA…|ALL]
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "fs"
import { fetchRetry } from "../nhs/lib/net.mjs"
import {
  hospitalsQuery, hospitalTypesQuery, typesFromSparql, websitesQuery, hospitalsFromSparql, websitesFromSparql, matchHospital, hospitalIndex,
  addWebsite, usableWebsite, websitesOfRow, MAX_HOSPITALS_PER_OPERATOR_SITE,
} from "./lib/sources.mjs"

const STAGE = "add-websites"
const DIR = "data/world/hospitals"
const CACHE = "data/world/wikidata"
const KEEP_DAYS = 30
const ENDPOINT = "https://query.wikidata.org/sparql"
// Wikidata asks every client to name itself; no personal details.
const UA = "FindwayHospitalMaps/1.0 (hospital map search; https://findway.ai)"

const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null)
const asked = (arg("--countries") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean)
const all = existsSync(DIR) ? readdirSync(DIR).filter((f) => /^[A-Z]{2}\.json$/.test(f)).map((f) => f.slice(0, 2)).sort() : []
const COUNTRIES = asked.includes("ALL") ? all : asked.filter((c) => all.includes(c))
if (!COUNTRIES.length) {
  console.error(`[${STAGE}] no hospital list for ${asked.join(",") || "(none given)"}: run node scripts/world/fetch-hospitals.mjs first. Run: --countries US`)
  process.exit(1)
}
mkdirSync(CACHE, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function sparql(query, retries = 3) {
  const res = await fetchRetry(
    ENDPOINT,
    {
      method: "POST",
      headers: { "user-agent": UA, accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ query }).toString(),
    },
    { retries, baseMs: 5000, timeoutMs: 90_000 }
  )
  const json = await res.json()
  await sleep(1500)
  return json
}

// Every kind of hospital, asked once per run.
let hospitalTypes = null
async function typesOfHospital() {
  if (hospitalTypes) return hospitalTypes
  try {
    hospitalTypes = typesFromSparql(await sparql(hospitalTypesQuery()))
  } catch (err) {
    console.warn(`[${STAGE}] the kinds of hospital did not come (${String(err.message).slice(0, 100)}); asking for plain hospitals only`)
  }
  if (!hospitalTypes?.length) hospitalTypes = ["Q16917"]
  return hospitalTypes
}

// One query, split in two and asked again when Wikidata runs out of time.
// Wikidata stops a query at 60 seconds, so asking the same one again rarely
// helps: one retry, then the halves. Each country gets WIKIDATA_BUDGET_MIN
// minutes; after that the kinds not yet asked are skipped (Germany and France
// took ten hours each before this).
const BUDGET_MS = Number(process.env.WIKIDATA_BUDGET_MIN ?? 60) * 60_000
let deadline = Infinity
let skipped = 0
async function askInParts(cc, types, need, into) {
  if (Date.now() > deadline) {
    skipped += types.length
    return into
  }
  try {
    return hospitalsFromSparql(await sparql(hospitalsQuery(cc, { types, need }), 1), into)
  } catch (err) {
    if (types.length > 1) {
      const half = Math.ceil(types.length / 2)
      return askInParts(cc, types.slice(half), need, await askInParts(cc, types.slice(0, half), need, into))
    }
    console.warn(`[${STAGE}] ${cc}: hospitals of kind ${types[0]} with a ${need} did not come (${String(err.message).slice(0, 100)})`)
    return into
  }
}

// One country's Wikidata hospitals, from disk when fetched within KEEP_DAYS.
async function wikidataHospitals(cc) {
  const file = `${CACHE}/${cc}.json`
  if (existsSync(file)) {
    const doc = JSON.parse(readFileSync(file, "utf8"))
    if (Date.now() - Date.parse(doc.fetchedAt) < KEEP_DAYS * 86_400_000 && doc.hospitals?.length) return doc
  }
  const types = await typesOfHospital()
  let hospitals = []
  deadline = Date.now() + BUDGET_MS
  skipped = 0
  for (let i = 0; i < types.length; i += 60) {
    for (const need of ["website", "operator"]) hospitals = await askInParts(cc, types.slice(i, i + 60), need, hospitals)
  }
  if (skipped) console.warn(`[${STAGE}] ${cc}: Wikidata time limit (${BUDGET_MS / 60_000} min) reached; ${skipped} kind-and-need asks skipped, using the ${hospitals.length} hospitals that came`)
  if (!hospitals.length) throw new Error("no answer for any kind of hospital")
  const doc = { country: cc, fetchedAt: new Date().toISOString(), hospitals, operators: {} }
  writeFileSync(file, JSON.stringify(doc) + "\n")
  return doc
}

// Websites of the operators OpenStreetMap names, looked up 200 at a time,
// remembered in the same cache file.
async function operatorWebsites(cc, doc, qids) {
  const missing = qids.filter((q) => !(q in doc.operators))
  for (let i = 0; i < missing.length; i += 200) {
    const batch = missing.slice(i, i + 200)
    try {
      const found = websitesFromSparql(await sparql(websitesQuery(batch)))
      for (const q of batch) doc.operators[q] = found[q] ?? []
    } catch (err) {
      console.warn(`[${STAGE}] ${cc}: operator websites lookup failed (${String(err.message).slice(0, 100)})`)
      break
    }
  }
  writeFileSync(`${CACHE}/${cc}.json`, JSON.stringify(doc) + "\n")
  return doc.operators
}

const totals = { hospitals: 0, before: 0, after: 0, own: 0, system: 0 }
for (const cc of COUNTRIES) {
  const file = `${DIR}/${cc}.json`
  const list = JSON.parse(readFileSync(file, "utf8"))
  const rows = list.hospitals ?? []
  const before = rows.filter((r) => websitesOfRow(r).length).length
  let wd
  try {
    wd = await wikidataHospitals(cc)
  } catch (err) {
    console.warn(`[${STAGE}] ${cc}: Wikidata did not answer (${String(err.message).slice(0, 120)}); list unchanged`)
    continue
  }

  // The hospital's own websites, and its system's, by OpenStreetMap row.
  const index = hospitalIndex(rows)
  const own = new Map()
  const system = new Map()
  let matched = 0
  for (const entry of wd.hospitals) {
    const row = matchHospital(rows, entry, { index })
    if (!row) continue
    matched++
    if (!row.wikidata) row.wikidata = entry.qid
    own.set(row, [...(own.get(row) ?? []), ...entry.websites])
    system.set(row, [...(system.get(row) ?? []), ...(entry.operatorWebsites ?? [])])
    if (entry.operators?.length) row.operatorWikidata = [...new Set([...(row.operatorWikidata ?? []), ...entry.operators])]
  }
  // The websites of whoever runs each hospital: Wikidata's operators and the
  // ones OpenStreetMap names.
  const opQids = [...new Set(rows.flatMap((r) => r.operatorWikidata ?? []))]
  if (opQids.length) {
    const ops = await operatorWebsites(cc, wd, opQids)
    for (const r of rows) for (const q of r.operatorWikidata ?? []) system.set(r, [...(system.get(r) ?? []), ...(ops[q] ?? [])])
  }

  // A "system" website shared by hundreds of hospitals is a ministry or a
  // national portal, not a health system's site with a page per hospital.
  const sharing = new Map()
  for (const urls of system.values()) for (const u of new Set(urls)) sharing.set(u, (sharing.get(u) ?? 0) + 1)

  let addedOwn = 0, addedSystem = 0
  for (const r of rows) {
    for (const u of own.get(r) ?? []) if (usableWebsite(u) && addWebsite(r, u, "wikidata")) addedOwn++
    for (const u of system.get(r) ?? []) {
      if (!usableWebsite(u) || sharing.get(u) > MAX_HOSPITALS_PER_OPERATOR_SITE) continue
      if (addWebsite(r, u, "health-system")) addedSystem++
    }
  }
  const after = rows.filter((r) => websitesOfRow(r).length).length
  list.websitesAddedAt = new Date().toISOString()
  writeFileSync(file, JSON.stringify(list) + "\n")
  totals.hospitals += rows.length
  totals.before += before
  totals.after += after
  totals.own += addedOwn
  totals.system += addedSystem
  console.log(
    `${cc}: ${rows.length} hospitals; Wikidata has ${wd.hospitals.length}, ${matched} matched. ` +
      `With a website: ${before} -> ${after} (+${addedOwn} own websites, +${addedSystem} health-system websites)`
  )
}
const pct = (n) => (totals.hospitals ? `${Math.round((n / totals.hospitals) * 100)}%` : "-")
console.log(
  `\n[${STAGE}] ${totals.hospitals} hospitals: ${totals.before} (${pct(totals.before)}) had a website, now ${totals.after} (${pct(totals.after)}); ` +
    `added ${totals.own} hospital websites and ${totals.system} health-system websites to search`
)

// Open connections (keep-alive sockets, the OCR reader, the browser) can keep
// Node running after the work is done, and the overnight script waits for it to
// exit: end here.
process.exit(process.exitCode ?? 0)
