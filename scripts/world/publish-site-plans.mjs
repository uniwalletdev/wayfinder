// Add the maps built from hospitals' own floor-plan PDFs (scripts/world/
// fetch-site-plans.mjs -> public/world/venues/) to the live database, and
// nothing else.
//
// Why not publish.mjs: that one replaces each country WHOLE (its hospital list,
// venues and plans) from the files build.mjs writes, and removes what it does
// not find. A run that only built PDF maps has no country lists, so it must not
// be used. This script only ADDS:
//   * a venue and its plans for each PDF map, when the hospital is already
//     listed in the live app and has no map yet (--replace to overwrite one);
//   * the hospital's "mapped" flag, and the country's mapped count.
// It never deletes or changes anything else. Every venue it adds is recorded
// in published-site-plans.txt, and --undo removes exactly those again. A map it
// replaces (--replace) is first copied to published-site-plans-backup.jsonl,
// and --undo puts it back.
//
// Safe by default: without --apply it only reports what it would do.
//
//   node scripts/world/publish-site-plans.mjs                     # report only
//   node scripts/world/publish-site-plans.mjs --apply --limit 10  # add the 10 richest
//   node scripts/world/publish-site-plans.mjs --apply --only osm-us-r10601053,osm-ca-w590820287
//   node scripts/world/publish-site-plans.mjs --apply --all       # add every one that passes
//   node scripts/world/publish-site-plans.mjs --undo              # remove what this script added
//   node scripts/world/publish-site-plans.mjs --undo --only <ids>  # just those
//
// Every map for a hospital with nothing in the app yet, unchecked:
//   node scripts/world/publish-site-plans.mjs --review-csv maps-review.csv --prefill-new
//   node scripts/world/publish-site-plans.mjs --from-csv maps-review.csv --apply
//
// Reviewing by eye (recommended: the pipeline sometimes gives one hospital's
// map to a sister hospital on the same website):
//   node scripts/world/publish-site-plans.mjs --review-csv maps-review.csv
//        writes a spreadsheet: each hospital, the PDF it was built from, whether
//        the PDF's name matches the hospital, and what the app has now. Put Y in
//        the "decision" column to add a map, R to replace the app's map with it.
//   node scripts/world/publish-site-plans.mjs --from-csv maps-review.csv            # preview those
//   node scripts/world/publish-site-plans.mjs --from-csv maps-review.csv --apply    # add them
//
// Options: --min-places N (default 5): skip maps with fewer places found.
//          --include-junk: keep maps whose source document looks like a memo,
//          flyer or construction notice (skipped by default).
//          --replace: overwrite a hospital's existing map in the live app.
//
// Reads DATABASE_URL from the environment or from .env in this folder.
import { existsSync, readFileSync, readdirSync, appendFileSync, writeFileSync } from "node:fs"

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const opt = (name, dflt) => {
  const i = args.indexOf(name)
  return i > -1 && args[i + 1] !== undefined ? args[i + 1] : dflt
}
const APPLY = flag("--apply")
const UNDO = flag("--undo")
const ALL = flag("--all")
const REPLACE = flag("--replace")
const INCLUDE_JUNK = flag("--include-junk")
const LIMIT = opt("--limit", null) === null ? null : Number(opt("--limit"))
let ONLY = opt("--only", "").split(",").map((s) => s.trim()).filter(Boolean)
const REVIEW_OUT = opt("--review-csv", null)
const FROM_CSV = opt("--from-csv", null)
// With --review-csv: pre-mark Y on the rows that need no judgement call: the
// PDF's name matches the hospital and the app has no map for it yet.
const PREFILL = flag("--prefill") || flag("--prefill-new")
// Also pre-mark the maps whose file name is plain but which come from the
// hospital's own website, the only hospital on it.
const PREFILL_OWN = flag("--prefill-own-site")
// Pre-mark Y on every map whose hospital has nothing in the app yet, whatever
// the name check says (the owner's choice: --undo takes any back out).
const PREFILL_NEW = flag("--prefill-new")
// Ids marked R in a review sheet: replace the app's map for these only.
let REPLACE_IDS = new Set()
const MIN_PLACES = Number(opt("--min-places", 5))

const VENUES = "public/world/venues"
const PLANS = "public/floorplans/osm"
const SHEETS = "data/world/mapped-sites.json"
const LEDGER = "published-site-plans.txt"
const BACKUP = "published-site-plans-backup.jsonl"
const MAX_SVG_BYTES = 5 * 1024 * 1024
// Words in a source document's name that mean it is not a wayfinding map.
const JUNK = ["memo", "support-group", "construction", "training", "screening", "health-fair", "newsletter",
  "rendering", "report", "presentation", "agenda", "minutes", "budget", "flyer-april"]

// ---- review sheet -------------------------------------------------------------

function csvCell(v) {
  return `"${String(v ?? "").replace(/"/g, '""')}"`
}

function parseCsv(text) {
  const rows = []
  let row = [], cell = "", q = false
  text = text.replace(/^\uFEFF/, "")
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === "," || ch === ";" || ch === "\t") { row.push(cell); cell = "" }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++
      row.push(cell); rows.push(row); row = []; cell = ""
    } else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim()))
}

// Words every hospital's name shares; they never count as a match.
const GENERIC = new Set(["hospital", "hospitals", "medical", "center", "centre", "health", "healthcare", "regional", "memorial",
  "community", "general", "saint", "clinic", "campus", "system", "services", "university", "county", "the", "and", "of", "for", "care", "sciences",
  // The same words in other European languages (accents already folded).
  "krankenhaus", "klinikum", "klinik", "kliniken", "universitatsklinikum", "universitaetsklinikum", "spital", "kreiskrankenhaus",
  "hopital", "hospitalier", "hospitaliere", "universitaire", "clinique", "regional", "ziekenhuis", "medisch", "centrum", "academisch",
  "ospedale", "ospedaliera", "ospedaliero", "azienda", "sanitaria", "policlinico", "presidio", "universitario", "universitaria",
  "hospitalario", "complejo", "sjukhus", "sygehus", "sykehus", "sairaala", "keskussairaala", "szpital", "wojewodzki", "nemocnice",
  "fakultni", "korhaz", "bolnica", "spitalul", "hospitalet", "centro", "saude", "salud", "sankt", "santa", "santo", "sainte"])
const plain = (t) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, "")
// The registrable domain (a.b.example.org -> example.org), to count how many
// hospitals one website serves.
function siteOf(url) {
  let h = ""
  try { h = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase() } catch { return "" }
  const parts = h.replace(/^www\./, "").split(".")
  const keep = parts.length > 2 && parts.at(-1).length === 2 && ["co", "com", "org", "net", "gov", "edu", "ac", "nhs"].includes(parts.at(-2)) ? 3 : 2
  return parts.slice(-keep).join(".")
}
let hospitalsPerSite = null
let websiteOfVenue = null
function loadHospitalSites() {
  if (hospitalsPerSite) return
  hospitalsPerSite = new Map()
  websiteOfVenue = new Map()
  const dir = "data/world/hospitals"
  for (const f of existsSync(dir) ? readdirSync(dir).filter((f) => /^[A-Z]{2}\.json$/.test(f)) : []) {
    const cc = f.slice(0, 2).toLowerCase()
    for (const h of JSON.parse(readFileSync(`${dir}/${f}`, "utf8")).hospitals ?? []) {
      const d = h.website ? siteOf(h.website) : ""
      if (!d) continue
      hospitalsPerSite.set(d, (hospitalsPerSite.get(d) ?? 0) + 1)
      websiteOfVenue.set(`osm-${cc}-${String(h.id).replace(/^osm-/, "")}`, d)
    }
  }
}
function hospitalsOn(site) {
  loadHospitalSites()
  return hospitalsPerSite.get(site) ?? 0
}
function ownSite(venueId) {
  loadHospitalSites()
  return websiteOfVenue.get(venueId) ?? null
}

// Does the PDF belong to this hospital? A PDF from a website other than the
// hospital's own (as OpenStreetMap records it) is someone else's map: the
// pipeline reassigns a document by a shared word in its name, which is how
// Morehouse General (Louisiana) got Ohio State's "Martha Morehouse" map. Words of the hospital's name that are
// in the website's address are the health system's brand ("Bon Secours" on
// bonsecours.com), shared by every hospital it runs, so they prove nothing.
// The hospital's own words ("Maryview") must be in the PDF's path. With no
// words of its own, the PDF counts only when the hospital is the one hospital
// on that website. Returns true (looks right), false (names something else) or
// null (cannot tell).
// Documents scripts/world/attribute-shared.mjs gave to a hospital because the
// document itself prints that hospital's name (and only that one of the site's).
let namedInside = null
function namedInsideDocument(url) {
  if (!namedInside) {
    namedInside = new Set()
    try {
      for (const c of JSON.parse(readFileSync("data/world/plan-candidates.json", "utf8")).candidates ?? [])
        if (c.attributedBy === "document-text") namedInside.add(c.url)
    } catch {}
  }
  return namedInside.has(url)
}

function nameMatches(name, urls, venueId) {
  const url = urls[0] ?? ""
  if (!url) return null
  if (namedInsideDocument(url)) {
    const own = venueId ? ownSite(venueId) : null
    return own && siteOf(url) !== own ? false : true
  }
  const own = venueId ? ownSite(venueId) : null
  if (own && siteOf(url) !== own) return false
  let host = "", path = ""
  try { const u = new URL(url); host = u.hostname.toLowerCase(); path = u.pathname } catch { return null }
  try { path = decodeURIComponent(path) } catch {}
  const hostFlat = host.replace(/[^a-z0-9]+/g, "")
  const pathFlat = plain(path).replace(/[^a-z0-9]+/g, "")
  const words = plain(name).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !GENERIC.has(w))
  const specific = words.filter((w) => !hostFlat.includes(w))
  if (specific.some((w) => pathFlat.includes(w))) return true
  // A plain file name ("campus-map.pdf") on the hospital's own website, with
  // no other listed hospital on that website: very likely its map.
  if (own && siteOf(url) === own && hospitalsOn(own) === 1) return "own"
  if (specific.length) return false
  return null
}

// What --prefill writes in the decision column: Y to add a map the app does
// not have; R to replace a building-outline map ("campus", drawn from
// OpenStreetMap) with the hospital's own map when that has more places.
function prefillFor(c, m) {
  if (!PREFILL || !c.checked) return ""
  if (PREFILL_NEW && !c.skip) return "Y"
  // With --prefill-new: also any map in the app (of any kind) that has fewer
  // places than the hospital's own map, empty ones included.
  // An indoor map already in the app is kept unless the new one is clearly
  // richer (a quarter more places): one or two more labels on a picture is not
  // worth losing a floor-by-floor map for.
  if (PREFILL_NEW && c.existing && /already has a map/.test(c.skip ?? "")) {
    const have = c.existing.places ?? 0
    if (c.existing.kind === "indoor" ? c.places >= Math.max(have + 1, have * 1.25) : c.places > have) return "R"
  }
  const sure = m === true || (PREFILL_OWN && m === "own")
  if (!sure) return ""
  if (!c.skip) return "Y"
  if (c.existing?.kind === "campus" && c.places > (c.existing.places ?? 0) && /already has a map/.test(c.skip)) return "R"
  return ""
}

function writeReview(path, list) {
  const order = (c) => (c.skip ? (c.existing ? 1 : 2) : 0)
  const sorted = [...list].sort((a, b) => order(a) - order(b) || b.places - a.places)
  const head = ["decision", "name check", "hospital", "country", "places", "floors", "in the app now", "status", "PDF it was built from", "id"]
  const lines = [head.map(csvCell).join(",")]
  const tally = { Y: 0, R: 0 }
  const checks = {}
  const statuses = {}
  const inApp = { better: 0, same: 0, empty: 0, kinds: {} }
  for (const c of sorted) {
    if (c.existing) {
      inApp.kinds[c.existing.kind] = (inApp.kinds[c.existing.kind] ?? 0) + 1
      if (!c.existing.places) inApp.empty++
      if ((c.existing.places ?? 0) >= c.places) inApp.same++
      else inApp.better++
    }
    const m = nameMatches(c.venue.name, c.src.map((s) => s.url), c.venue.id)
    const d = prefillFor(c, m)
    if (d) tally[d]++
    const check = m === true ? "looks right" : m === "own" ? "likely right: its own website, the only hospital on it" : m === false ? "CHECK: PDF names something else" : "check"
    checks[check] = (checks[check] ?? 0) + 1
    const status = c.skip ?? "ready to add"
    statuses[status] = (statuses[status] ?? 0) + 1
    lines.push([
      d,
      check,
      c.venue.name,
      c.row?.country ?? "",
      c.places,
      c.plans.length,
      !c.checked ? "not checked (no DATABASE_URL)" : c.existing ? `${c.existing.kind} map, ${c.existing.places} places` : "no map",
      status,
      c.src[0]?.url ?? "",
      c.venue.id,
    ].map(csvCell).join(","))
  }
  writeFileSync(path, "\uFEFF" + lines.join("\r\n") + "\r\n")
  console.log(`\nWrote ${path}: ${sorted.length} maps.`)
  console.log(`\nWhere each one stands:`)
  for (const [k, n] of Object.entries(statuses).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${k}`)
  const inAppN = Object.values(inApp.kinds).reduce((a, b) => a + b, 0)
  if (inAppN) {
    console.log(`\nOf the ${inAppN} hospitals with a map in the app already (${Object.entries(inApp.kinds).map(([k, n]) => `${n} ${k}`).join(", ")}):`)
    console.log(`  ${String(inApp.same).padStart(5)}  the app's map has as many places or more: kept`)
    console.log(`  ${String(inApp.better).padStart(5)}  the hospital's own map has more places${inApp.empty ? ` (${inApp.empty} of the app's are empty)` : ""}: --prefill-new marks these R`)
  }
  console.log(`\nName check:`)
  for (const [k, n] of Object.entries(checks).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${k}`)
  if (PREFILL) {
    console.log(`\nPre-marked ${tally.Y} Y (new maps) and ${tally.R} R (the hospital's own map in place of a map with fewer places).` +
      (sorted.some((c) => !c.checked) ? " (None checked against the app: no DATABASE_URL, so none pre-marked.)" : "") +
      (PREFILL_OWN ? "" : `\nAdd --prefill-own-site to also pre-mark the "likely right" ones.`))
  }
  console.log(`Open it in Excel, open each PDF link, and put Y (add) or R (replace the app's map) in the "decision" column.`)
  console.log(`Then preview:  node scripts/world/publish-site-plans.mjs --from-csv ${path}`)
}

// A junk word must stand on its own: "memo" is a memo, but not the start of
// "memorial" (which every Memorial hospital's web address contains).
const JUNK_RE = JUNK.map((w) => new RegExp(`(^|[^a-z])${w.replace(/-/g, "[-_ ]?")}([^a-z]|$)`, "i"))
function isJunk(text) {
  return JUNK_RE.some((re) => re.test(text))
}

function stop(msg) {
  console.error(`\nStopped: ${msg}\n`)
  process.exit(1)
}

// DATABASE_URL from the environment, else from .env (no dependency needed).
function databaseUrl() {
  let url = process.env.DATABASE_URL || process.env.DATABASE_PUBLIC_URL || ""
  if (!url && existsSync(".env")) {
    for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
      const m = /^\s*(DATABASE_URL|DATABASE_PUBLIC_URL)\s*=\s*(.*)\s*$/.exec(line)
      if (m && m[2]) { url = m[2]; break }
    }
  }
  return url.trim().replace(/^['"]+|['"]+$/g, "")
}

// The live hospital row a venue belongs to: venues are osm-us-w123, rows osm-w123 in country US.
function rowOf(venueId) {
  const m = /^osm-([a-z]{2})-(.+)$/.exec(venueId)
  return m ? { country: m[1].toUpperCase(), id: `osm-${m[2]}` } : null
}

// ---- what was built ---------------------------------------------------------

function sourcesByVenue() {
  const map = new Map()
  if (!existsSync(SHEETS)) return map
  const doc = JSON.parse(readFileSync(SHEETS, "utf8"))
  for (const s of doc.sheets ?? []) {
    const code = s.hospitalCode ?? s.auto?.hospitalCode
    if (!code || !s.countryCode) continue
    const id = `osm-${s.countryCode.toLowerCase()}-${code.replace(/^osm-/, "")}`
    if (!map.has(id)) map.set(id, [])
    map.get(id).push({ slug: s.slug ?? "", url: s.auto?.sourceUrl ?? "" })
  }
  return map
}

// Maps known to be filed under the wrong hospital (data/world/reassign-maps.json).
// Rebuilding re-creates them under that hospital until reassign.mjs moves them
// again, so they are never offered for it.
function misfiled() {
  const f = "data/world/reassign-maps.json"
  if (!existsSync(f)) return new Set()
  try {
    return new Set((JSON.parse(readFileSync(f, "utf8")).moves ?? []).map((m) => m.from))
  } catch {
    return new Set()
  }
}

// Maps checked by hand and turned down (data/world/not-these-maps.json).
function turnedDown() {
  const f = "data/world/not-these-maps.json"
  if (!existsSync(f)) return new Set()
  try {
    return new Set(JSON.parse(readFileSync(f, "utf8")).ids ?? [])
  } catch {
    return new Set()
  }
}

function candidates() {
  const wrong = misfiled()
  const no = turnedDown()
  if (!existsSync(VENUES)) stop(`${VENUES} does not exist. Run: node scripts/world/site-plans/build.mjs`)
  const sources = sourcesByVenue()
  const out = []
  for (const f of readdirSync(VENUES).filter((f) => f.endsWith(".json")).sort()) {
    const venue = JSON.parse(readFileSync(`${VENUES}/${f}`, "utf8"))
    const row = rowOf(venue.id)
    const src = sources.get(venue.id) ?? []
    const plans = []
    for (const p of venue.floorPlans ?? []) {
      const path = `${PLANS}/${venue.id}/${p.id}.svg`
      if (!existsSync(path)) continue
      const svg = readFileSync(path, "utf8")
      if (svg.length > MAX_SVG_BYTES) continue
      plans.push({ id: p.id, svg })
    }
    let skip = null
    if (!row) skip = "unrecognised id"
    else if (wrong.has(venue.id)) skip = "filed under the wrong hospital (reassign.mjs moves it)"
    else if (no.has(venue.id)) skip = "checked and turned down (data/world/not-these-maps.json)"
    else if (!plans.length) skip = "no usable plan image"
    else if ((venue.waypoints ?? []).length < MIN_PLACES) skip = `fewer than ${MIN_PLACES} places`
    else if (!INCLUDE_JUNK && src.length && src.every((s) => isJunk(`${s.slug} ${s.url}`)))
      skip = "source looks like a memo/flyer, not a map"
    out.push({ venue, row, plans, src, places: (venue.waypoints ?? []).length, skip })
  }
  return out
}

// ---- database ---------------------------------------------------------------

async function connect() {
  const url = databaseUrl()
  if (!url) return null
  let pg
  try {
    pg = (await import("pg")).default
  } catch {
    stop("the 'pg' package is missing. Run: npm install")
  }
  const host = (() => { try { return new URL(url).hostname } catch { return "" } })()
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".railway.internal") || /sslmode=disable/.test(url)
  const client = new pg.Client({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } })
  await client.connect()
  return client
}

async function recountCountries(client, countries) {
  for (const c of countries) {
    await client.query(
      `update public.world_countries set mapped = (select count(*)::int from public.world_hospitals where country = $1 and mapped), updated_at = now()
        where country = $1`,
      [c]
    )
  }
}

async function undo(client) {
  if (!existsSync(LEDGER)) stop(`${LEDGER} not found: nothing was added by this script from this folder.`)
  // First action per venue wins: it describes the app as it was before this script.
  const actions = new Map()
  for (const line of readFileSync(LEDGER, "utf8").split(/\r?\n/)) {
    const [id, , , action] = line.split("\t").map((x) => (x ?? "").trim())
    if (id?.startsWith("osm-") && !actions.has(id)) actions.set(id, action === "replaced" ? "replaced" : "added")
  }
  if (ONLY.length) for (const id of [...actions.keys()]) if (!ONLY.includes(id)) actions.delete(id)
  if (!actions.size) stop(ONLY.length ? `none of those ids were added by this script.` : `${LEDGER} lists nothing to undo.`)
  const backups = new Map()
  if (existsSync(BACKUP)) {
    for (const line of readFileSync(BACKUP, "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue
      const b = JSON.parse(line)
      if (!backups.has(b.id)) backups.set(b.id, b)
    }
  }
  const added = [...actions].filter(([, a]) => a === "added").map(([id]) => id)
  const replaced = [...actions].filter(([, a]) => a === "replaced").map(([id]) => id)
  const restorable = replaced.filter((id) => backups.has(id))
  const lost = replaced.filter((id) => !backups.has(id))
  console.log(`${APPLY ? "Undoing" : "Would undo"}: remove ${added.length} map(s) this script added; put back ${restorable.length} map(s) it replaced.`)
  if (lost.length) console.log(`  no backup found for ${lost.length} replaced map(s), left as they are: ${lost.join(", ")}`)
  if (!APPLY) { console.log("\nNothing changed. Add --apply:  node scripts/world/publish-site-plans.mjs --undo --apply"); return }
  await client.query("begin")
  try {
    const countries = new Set()
    for (const id of added) {
      const row = rowOf(id)
      await client.query("delete from public.world_venues where id = $1", [id]) // plans go with it (on delete cascade)
      if (row) {
        await client.query("update public.world_hospitals set mapped = false where country = $1 and id = $2", [row.country, row.id])
        countries.add(row.country)
      }
    }
    for (const id of restorable) {
      const b = backups.get(id)
      await client.query(
        `insert into public.world_venues (id, country, kind, venue, updated_at) values ($1, $2, $3, $4::jsonb, now())
         on conflict (id) do update set country = excluded.country, kind = excluded.kind, venue = excluded.venue, updated_at = now()`,
        [b.id, b.country, b.kind, JSON.stringify(b.venue)]
      )
      await client.query("delete from public.world_plans where venue_id = $1", [id])
      for (const p of b.plans) await client.query("insert into public.world_plans (venue_id, plan_id, svg) values ($1, $2, $3)", [id, p.plan_id, p.svg])
    }
    await recountCountries(client, countries)
    await client.query("commit")
  } catch (err) {
    await client.query("rollback")
    throw err
  }
  if (ONLY.length) {
    // Keep the ledger lines (and backups) of everything not undone.
    const keepLine = (l) => !actions.has(l.split("\t")[0].trim())
    writeFileSync(LEDGER, readFileSync(LEDGER, "utf8").split(/\r?\n/).filter((l) => l && keepLine(l)).join("\n") + "\n")
    if (existsSync(BACKUP))
      writeFileSync(BACKUP, readFileSync(BACKUP, "utf8").split(/\r?\n/).filter((l) => l.trim() && !actions.has(JSON.parse(l).id)).map((l) => l + "\n").join(""))
  } else {
    writeFileSync(LEDGER, `# emptied by --undo on ${new Date().toISOString()}\n`)
    if (existsSync(BACKUP)) writeFileSync(BACKUP, "")
  }
  console.log(`Done: removed ${added.length}, restored ${restorable.length}.${ONLY.length ? " Everything else this script added stays." : " The maps this script touched are back as they were."}`)
}

async function main() {
  if (APPLY && !UNDO && !ALL && LIMIT === null && !ONLY.length && !FROM_CSV)
    stop("--apply needs a batch size: --limit 10 for a first batch, --only <ids>, --from-csv <sheet>, or --all.")

  const client = await connect()
  if (!client && (APPLY || UNDO)) stop("no DATABASE_URL. Add a line DATABASE_URL=<your Railway Postgres URL> to the .env file in this folder.")
  try {
    if (UNDO) return await undo(client)

    if (FROM_CSV) {
      if (!existsSync(FROM_CSV)) stop(`${FROM_CSV} not found.`)
      const rows = parseCsv(readFileSync(FROM_CSV, "utf8"))
      const head = rows.shift().map((h) => h.trim().toLowerCase())
      const di = head.indexOf("decision"), ii = head.indexOf("id")
      if (di < 0 || ii < 0) stop(`${FROM_CSV} has no "decision" and "id" columns. Make it with --review-csv.`)
      const picked = rows.map((r) => ({ d: (r[di] ?? "").trim().toUpperCase(), id: (r[ii] ?? "").trim() })).filter((r) => r.id && /^(Y|YES|R)$/.test(r.d))
      if (!picked.length) stop(`no rows in ${FROM_CSV} have Y or R in the "decision" column.`)
      ONLY = picked.map((r) => r.id)
      REPLACE_IDS = new Set(picked.filter((r) => r.d === "R").map((r) => r.id))
      console.log(`${FROM_CSV}: ${ONLY.length} map(s) marked (${REPLACE_IDS.size} to replace the app's map).`)
    }
    if (APPLY && !UNDO && !ALL && LIMIT === null && !ONLY.length)
      stop("--apply needs a batch size: --limit 10 for a first batch, --only <ids>, --from-csv <sheet>, or --all.")

    let list = candidates()
    if (ONLY.length) list = list.filter((c) => ONLY.includes(c.venue.id))

    // What the live app already has.
    if (client) {
      const ids = list.map((c) => c.venue.id)
      const rows = list.filter((c) => c.row)
      const existing = new Map(
        (await client.query(
          `select v.id, v.kind, jsonb_array_length(coalesce(v.venue->'waypoints', '[]'::jsonb))::int as places,
                  (select count(*)::int from public.world_plans p where p.venue_id = v.id) as plans
             from public.world_venues v where v.id = any($1::text[])`,
          [ids]
        ).catch(() => ({ rows: [] }))).rows.map((r) => [r.id, r])
      )
      const haveVenue = new Set(existing.keys())
      for (const c of list) { c.existing = existing.get(c.venue.id); c.checked = true }
      const haveRow = new Set(
        (await client.query("select country || '/' || id as k from public.world_hospitals where (country || '/' || id) = any($1::text[])", [rows.map((c) => `${c.row.country}/${c.row.id}`)]).catch(() => ({ rows: [] }))).rows.map((r) => r.k)
      )
      for (const c of list) {
        if (c.skip) continue
        if (!haveRow.has(`${c.row.country}/${c.row.id}`)) c.skip = "hospital not listed in the live app"
        else if (haveVenue.has(c.venue.id) && !REPLACE && !REPLACE_IDS.has(c.venue.id)) c.skip = "already has a map in the app (--replace to overwrite)"
        else c.replacing = haveVenue.has(c.venue.id)
      }
    }

    if (REVIEW_OUT) return writeReview(REVIEW_OUT, list)

    const ready = list.filter((c) => !c.skip).sort((a, b) => b.places - a.places)
    const batch = ALL || ONLY.length ? ready : ready.slice(0, LIMIT ?? ready.length)
    const skipped = list.filter((c) => c.skip)

    console.log(`\n${list.length} map(s) built from hospital PDFs; ${ready.length} can be added${client ? "" : " (not checked against the live app: no DATABASE_URL)"}.`)
    const reasons = {}
    for (const c of skipped) reasons[c.skip] = (reasons[c.skip] ?? 0) + 1
    for (const [r, n] of Object.entries(reasons)) console.log(`  skipped ${n}: ${r}`)
    const inApp = skipped.filter((c) => c.existing)
    if (inApp.length) {
      console.log(`\nAlready in the app (add --replace to swap in the PDF map; --undo can put the old one back):`)
      for (const c of inApp)
        console.log(`  ${c.venue.id.padEnd(22)} ${c.venue.name}\n${" ".repeat(26)}now: ${c.existing.kind} map, ${c.existing.places} places, ${c.existing.plans} plan(s)   PDF: ${c.places} places, ${c.plans.length} plan(s)`)
    }
    console.log(`\n${APPLY ? "Adding" : "Would add"} ${batch.length}:`)
    for (const c of batch)
      console.log(`  ${c.venue.id.padEnd(22)} ${String(c.places).padStart(4)} places  ${c.plans.length} plan(s)  ${c.venue.name}${c.replacing ? `  [replaces ${c.existing?.kind ?? "existing"} map with ${c.existing?.places ?? "?"} places]` : ""}${c.src[0]?.url ? `\n${" ".repeat(26)}${c.src[0].url}` : ""}`)

    if (!APPLY) {
      console.log(`\nNothing changed. To add these, run the same command with --apply${LIMIT === null && !ONLY.length ? " --limit 10" : ""}.`)
      return
    }
    if (!batch.length) return

    await client.query("begin")
    try {
      const countries = new Set()
      for (const c of batch) {
        if (c.replacing) {
          const old = (await client.query("select id, country, kind, venue from public.world_venues where id = $1", [c.venue.id])).rows[0]
          const oldPlans = (await client.query("select plan_id, svg from public.world_plans where venue_id = $1", [c.venue.id])).rows
          if (old) appendFileSync(BACKUP, JSON.stringify({ ...old, plans: oldPlans, savedAt: new Date().toISOString() }) + "\n")
        }
        const kind = c.venue.floorPlans?.[0]?.id === "site" ? "campus" : "indoor"
        await client.query(
          `insert into public.world_venues (id, country, kind, venue, updated_at) values ($1, $2, $3, $4::jsonb, now())
           on conflict (id) do update set country = excluded.country, kind = excluded.kind, venue = excluded.venue, updated_at = now()`,
          [c.venue.id, c.row.country, kind, JSON.stringify(c.venue)]
        )
        for (const p of c.plans) {
          await client.query(
            `insert into public.world_plans (venue_id, plan_id, svg) values ($1, $2, $3)
             on conflict (venue_id, plan_id) do update set svg = excluded.svg`,
            [c.venue.id, p.id, p.svg]
          )
        }
        await client.query("delete from public.world_plans where venue_id = $1 and not (plan_id = any($2::text[]))", [c.venue.id, c.plans.map((p) => p.id)])
        await client.query("update public.world_hospitals set mapped = true where country = $1 and id = $2", [c.row.country, c.row.id])
        countries.add(c.row.country)
      }
      await recountCountries(client, countries)
      await client.query("commit")
    } catch (err) {
      await client.query("rollback")
      throw err
    }
    if (!existsSync(LEDGER)) writeFileSync(LEDGER, "# venues touched by scripts/world/publish-site-plans.mjs; --undo reverses them\n")
    for (const c of batch)
      appendFileSync(LEDGER, `${c.venue.id}\t${c.venue.name}\t${new Date().toISOString()}\t${c.replacing ? "replaced" : "added"}\n`)
    const replacedN = batch.filter((c) => c.replacing).length
    console.log(`\nDone: ${batch.length} map(s) are now in the app${replacedN ? ` (${replacedN} replaced an existing map, backed up in ${BACKUP})` : ""}.`)
    console.log(`Recorded in ${LEDGER}. To reverse:  node scripts/world/publish-site-plans.mjs --undo --apply`)
  } finally {
    if (client) await client.end()
  }
}

main().catch((err) => stop(err.message))
