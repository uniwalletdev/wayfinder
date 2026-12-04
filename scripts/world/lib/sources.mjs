// More places to learn a hospital's website from than OpenStreetMap alone.
//
// The map search can only look on a hospital's website if it knows the
// address, and OpenStreetMap records one for only some hospitals (in many
// countries, a minority). Wikidata records an "official website" (P856) for
// tens of thousands of hospitals, and for the health system or authority that
// runs each one (operator P137, parent organisation P749), whose site often has
// a page, and a map, for every hospital it runs.
//
// These helpers are pure, so scripts/world/test/sources.test.mjs checks them
// without a network: reading Wikidata's answer, matching a Wikidata hospital to
// the OpenStreetMap one it is, and adding the websites to the hospital's row.
import { distinctiveWords, websiteOf } from "./plans.mjs"

// Metres between two points.
export function metres(a, b) {
  const k = Math.PI / 180
  const x = (b.lng - a.lng) * k * Math.cos(((a.lat + b.lat) / 2) * k)
  const y = (b.lat - a.lat) * k
  return Math.hypot(x, y) * 6371000
}

// Every kind of hospital Wikidata has (hospital and its subclasses: teaching
// hospital, children's hospital, …), asked once, so the per-country queries
// below need no subclass walk: that walk, joined with the operators, is what
// ran past Wikidata's 60-second limit for the United States.
export const hospitalTypesQuery = () => `SELECT DISTINCT ?type WHERE { ?type wdt:P279* wd:Q16917 }`

// The SPARQL for one country's hospitals of the given kinds that record what
// the search needs: an official website (need "website") or whoever runs them
// (need "operator": the operator P137 or parent organisation P749, whose
// websites are looked up separately). Only those are of use here, and asking
// for one at a time keeps each answer small.
export function hospitalsQuery(cc, { types = ["Q16917"], need = "website" } = {}) {
  const required = need === "operator" ? "?item wdt:P137|wdt:P749 ?operator ." : "?item wdt:P856 ?website ."
  return `SELECT ?item ?itemLabel ?coord ?website ?operator WHERE {
  VALUES ?type { ${types.map((t) => `wd:${t}`).join(" ")} }
  ?country wdt:P297 "${cc}" .
  ?item wdt:P31 ?type ; wdt:P17 ?country .
  ${required}
  OPTIONAL { ?item wdt:P625 ?coord }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,[AUTO_LANGUAGE]" }
}`
}

// ["Q16917", …] from hospitalTypesQuery's answer.
export const typesFromSparql = (json) => [...new Set((json?.results?.bindings ?? []).map((b) => qidOf(b.type?.value)).filter(Boolean))]

// The websites of the organisations OpenStreetMap names as a hospital's
// operator or brand (operator:wikidata, brand:wikidata).
export function websitesQuery(qids) {
  return `SELECT ?item ?website WHERE { VALUES ?item { ${qids.map((q) => `wd:${q}`).join(" ")} } ?item wdt:P856 ?website }`
}

const qidOf = (uri) => /Q\d+$/.exec(String(uri ?? ""))?.[0] ?? null

// "Point(-93.26 44.95)" -> { lat, lng }
function pointOf(wkt) {
  const m = /Point\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(String(wkt ?? ""))
  return m ? { lng: Number(m[1]), lat: Number(m[2]) } : null
}

// Wikidata's rows (one per item × website × operator) as one entry per
// hospital: { qid, name, lat, lng, websites[], operators[], operatorWebsites[] }.
// Pass `into` to add to entries from an earlier answer.
export function hospitalsFromSparql(json, into = []) {
  const byQid = new Map(into.map((e) => [e.qid, e]))
  for (const b of json?.results?.bindings ?? []) {
    const qid = qidOf(b.item?.value)
    if (!qid) continue
    const e = byQid.get(qid) ?? { qid, name: null, lat: null, lng: null, websites: [], operators: [], operatorWebsites: [] }
    e.operators ??= []
    const label = b.itemLabel?.value
    if (label && label !== qid) e.name ??= label
    const p = pointOf(b.coord?.value)
    if (p && e.lat === null) Object.assign(e, p)
    const w = b.website?.value
    if (w && !e.websites.includes(w)) e.websites.push(w)
    const op = qidOf(b.operator?.value)
    if (op && !e.operators.includes(op)) e.operators.push(op)
    const ow = b.operatorWebsite?.value
    if (ow && !e.operatorWebsites.includes(ow)) e.operatorWebsites.push(ow)
    byQid.set(qid, e)
  }
  return [...byQid.values()]
}

// { Q123: ["https://…"] } from websitesQuery's answer.
export function websitesFromSparql(json) {
  const out = {}
  for (const b of json?.results?.bindings ?? []) {
    const qid = qidOf(b.item?.value)
    if (qid && b.website?.value) (out[qid] ??= []).includes(b.website.value) || out[qid].push(b.website.value)
  }
  return out
}

// Is this Wikidata hospital that OpenStreetMap hospital?
//   - the same Wikidata id, which OpenStreetMap often records (wikidata tag);
//   - or close by with the same name: every distinctive word of the shorter
//     name is in the longer one ("Abbott Northwestern" in "Abbott Northwestern
//     Hospital"), within 1.5 km, the size of a large campus;
//   - or very close (150 m) sharing at least one distinctive word, for names
//     written differently in the two (a translation, an old name).
// Of several, the nearest wins. Returns the row or null.
export function matchHospital(rows, entry, { index } = {}) {
  if (index?.byQid?.has(entry.qid)) return index.byQid.get(entry.qid)
  if (!Number.isFinite(entry.lat) || !entry.name) return null
  const words = new Set(distinctiveWords(entry.name))
  let best = null
  for (const row of index?.near ? index.near(entry) : rows) {
    const d = metres(entry, row)
    if (d > 1500) continue
    const theirs = new Set(distinctiveWords(row.name))
    const [short, long] = words.size <= theirs.size ? [words, theirs] : [theirs, words]
    const same = short.size > 0 && [...short].every((w) => long.has(w))
    const shared = [...words].some((w) => theirs.has(w))
    if (!(same || (shared && d <= 150))) continue
    if (!best || d < best.d) best = { row, d }
  }
  return best?.row ?? null
}

// A grid over the rows so matching 10,000 Wikidata hospitals against 10,000
// OpenStreetMap ones does not compare every pair.
export function hospitalIndex(rows) {
  const byQid = new Map(rows.filter((r) => r.wikidata).map((r) => [r.wikidata, r]))
  const cell = (lat, lng) => `${Math.floor(lat * 50)}:${Math.floor(lng * 50)}`
  const grid = new Map()
  for (const r of rows) {
    if (!Number.isFinite(r.lat)) continue
    const k = cell(r.lat, r.lng)
    ;(grid.get(k) ?? grid.set(k, []).get(k)).push(r)
  }
  const near = (p) => {
    const out = []
    const [y, x] = [Math.floor(p.lat * 50), Math.floor(p.lng * 50)]
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) out.push(...(grid.get(`${y + dy}:${x + dx}`) ?? []))
    return out
  }
  return { byQid, near }
}

const hostKey = (url) => {
  const site = websiteOf({ website: url })
  return site ? new URL(site.origin).hostname.toLowerCase().replace(/^www\./, "") : null
}

// Every website a row records: its own, then any more the other sources added.
export function websitesOfRow(row) {
  return [row?.website, ...(row?.moreWebsites ?? []).map((w) => w.url)].filter(Boolean)
}

// Add a website to a hospital's row. With none recorded, it becomes the
// website; otherwise one on a host the row does not have yet is added to
// moreWebsites, so the search looks there too. `from` says which source it
// came from, for the review list. Returns true when the row changed.
export function addWebsite(row, url, from) {
  const key = hostKey(url)
  if (!key) return false
  if (websitesOfRow(row).some((w) => hostKey(w) === key)) return false
  if (!row.website) {
    row.website = url
    row.websiteFrom = from
  } else {
    row.moreWebsites = [...(row.moreWebsites ?? []), { url, from }]
  }
  return true
}

// Websites that are not one hospital's or one health system's: a government
// portal or an encyclopedia page that a run would spend hours crawling for
// nothing. An operator website shared by more than `max` hospitals is one of
// those (a ministry of health); so is any host below.
const NOT_A_HOSPITAL_SITE = /(^|\.)(wikipedia\.org|wikidata\.org|facebook\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|google\.[a-z.]+|goo\.gl|bit\.ly|yelp\.com|healthgrades\.com)$/i
export function usableWebsite(url) {
  const key = hostKey(url)
  return !!key && !NOT_A_HOSPITAL_SITE.test(key)
}
export const MAX_HOSPITALS_PER_OPERATOR_SITE = 250
