#!/usr/bin/env node
// Builds the hospital groups (NHS trusts with more than one hospital) that the
// app shows as one card: src/lib/venues/hospital-groups-data.ts.
//
//   node scripts/nhs/build-hospital-groups.mjs
//
// From:
//   src/lib/venues/nhs-hospitals-data.ts  the NHS register's hospital sites
//   src/lib/venues/catalog-data.ts        the mapped hospitals (trust in the subtitle)
//   data/ods-parents.json                 site code → trust code, for codes that do not start with it
//   data/raw/ods/etr.csv                  trust codes and names
//   data/hospital-groups.json             hand-checked corrections (wins over all of the above)
//
// The register lists every place a trust works, not only its hospitals: its
// clinics at other trusts' hospitals ("UCLH Outreach: Portland Hospital"),
// emergency departments and outpatient units as their own sites, and the
// same hospital under old and new names. So: service units and outreach sites
// are dropped, the entries at one hospital are merged into one, a hospital
// claimed by two trusts goes to the one that runs it, and a trust needs two
// hospitals left to be a group.

import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const read = (p) => readFileSync(path.join(ROOT, p), "utf8")

// ---- inputs ----------------------------------------------------------------

const siteRe = /\["((?:[^"\\]|\\.)*)", ([\d.-]+), ([\d.-]+), "([A-Z0-9]*)", "([^"]*)"\]/g
const sites = [...read("src/lib/venues/nhs-hospitals-data.ts").matchAll(siteRe)].map((m) => ({
  name: JSON.parse(`"${m[1]}"`),
  lat: Number(m[2]),
  lng: Number(m[3]),
  ods: m[4],
  postcode: m[5],
}))

const mapped = read("src/lib/venues/catalog-data.ts")
  .split("\n")
  .filter((l) => l.trim().startsWith('{"id"'))
  .map((l) => JSON.parse(l.trim().replace(/,$/, "")))
  .filter((v) => v.country === "GB" && v.category === "hospital" && !v.illustrative && v.visibility === "public")

const parents = JSON.parse(read("data/ods-parents.json"))
const trustNames = new Map(
  read("data/raw/ods/etr.csv")
    .split("\n")
    .filter(Boolean)
    .map((l) => l.match(/^([^,]+),("(?:[^"]|"")*"|[^,]*)/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^"|"$/g, "").replace(/""/g, '"')])
)
const curated = JSON.parse(read("data/hospital-groups.json"))
// Hospitals mapped as part of another map (data/mapped-within.json): a group
// lists them opening that map at their place.
const { readMappedWithin, placeIn } = await import("./lib/within.mjs")
const within = readMappedWithin()

// ---- helpers ---------------------------------------------------------------

const SMALL = new Set(["and", "of", "the", "for", "&", "nhs", "at", "in", "on"])
function titleCase(s) {
  return s
    .toLowerCase()
    .split(" ")
    .map((w, i) => (SMALL.has(w) && i > 0 ? (w === "nhs" ? "NHS" : w) : w.replace(/(^|[-(])([a-z])/g, (_, a, b) => a + b.toUpperCase())))
    .join(" ")
    .replace(/\bNhs\b/g, "NHS")
    .replace(/\bSt\.? /g, "St ")
}

const norm = (s) =>
  ` ${s
    .toLowerCase()
    .replace(/\bnhs ft\b/g, "nhs foundation trust")
    .replace(/['’.]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `

const trustByName = new Map([...trustNames].map(([code, name]) => [norm(name), code]))

function trustOfSite(ods) {
  if (!ods) return null
  if (parents[ods]) return parents[ods]
  if (/^R[A-Z0-9]{4}$/.test(ods)) return ods.slice(0, 3)
  return null
}

// What a trust is called in the app: "Barts Health NHS Trust" → "Barts Health".
function shortName(full) {
  return full
    .replace(/\s+NHS\s+(Foundation\s+)?Trust$/i, "")
    .replace(/\s+NHS\s+FT$/i, "")
    .trim()
}

// Not a hospital of its own: a service at a hospital, or a trust's clinic at
// someone else's.
const SERVICE =
  /outreach|\s@\s|liaison|\bed\b|\butc\b|urgent treatment|out-?patient|\bopd\b|\bcdc\b|diagnostic cent|surgical hub|\bdsu\b|day surgery unit|\(.*services\)|hospital at home|renal clinic|clinic -|^a ?& ?e\b|\ba&e\b|emergency department|minor injur|pharmacy|\bmortuary\b/i
// A trust's services at another organisation's hospital.
const VISITING = /outreach|\s@\s|\bat\s|\bprivate\b|nhs (fdn |foundation )?trust -|\b(bmi|spire|nuffield|optegra|circle|ramsay|sulis|hca|kims|benenden|bupa|priory|cygnet|pts)\b/i
// Trusts that are not hospital trusts: their "hospitals" in the register are
// wards and clinics inside other trusts' hospitals.
const NOT_HOSPITAL_TRUST = /mental health|partnership|community|ambulance|care services|social care|integrated care|learning disab/i
// A building or wing of a hospital named before it: "University College
// Hospital Grafton Way Building" is part of University College Hospital.
const PART = /\b(wing|building|block|centre|center|unit|annexe|department|ward|suite|tower)\b/i

const metres = (a, b) => {
  const k = 111320
  const dx = (a.lng - b.lng) * k * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180))
  const dy = (a.lat - b.lat) * k
  return Math.hypot(dx, dy)
}

const significant = (s) => norm(s).trim().split(" ").filter((w) => w.length > 3 && !["hospital", "hospitals", "foundation", "trust", "university", "teaching", "general", "royal", "community", "health", "healthcare", "london"].includes(w))

// ---- hospitals: one entry per hospital, with the trust that runs it --------

// Every listing (register site or mapped venue) with its trust.
const listings = []
for (const s of sites) {
  const trust = trustOfSite(s.ods)
  if (!trust) continue
  listings.push({ ...s, trust, kind: "site" })
}
for (const v of mapped) {
  const trustLabel = (v.subtitle ?? "").split(" · ")[0]
  const code = curated.mappedTrusts?.[v.id] ?? trustByName.get(norm(trustLabel))
  if (!code) continue
  listings.push({ name: v.name.split(" — ")[0], lat: v.center.lat, lng: v.center.lng, ods: null, postcode: v.postcode ?? "", trust: code, kind: "mapped", id: v.id })
}

const hidden = new Set(curated.hide ?? [])
const service = (l) => l.kind === "site" && (SERVICE.test(l.name) || VISITING.test(l.name) || hidden.has(l.ods))

// Places: listings at one hospital, whichever trust filed them. Two listings
// are one place when they share a postcode, or sit within 150 m with one name
// starting with the other's, or a mapped venue sits within 250 m of a site.
const places = []
// Listings checked to be different hospitals, however close: two hospitals in
// one building, or across a square from each other.
const apartPairs = (curated.apart ?? []).map((pair) => new Set(pair))
const idOf = (l) => l.ods ?? l.id
const apart = (a, b) => apartPairs.some((pair) => pair.has(idOf(a)) && pair.has(idOf(b)))
function placeOf(l) {
  for (const p of places) {
    if (p.listings.some((o) => apart(l, o))) continue
    for (const o of p.listings) {
      const d = metres(l, o)
      const sameCode = l.postcode && o.postcode && l.postcode === o.postcode && d < 600
      const nameInside = d < 200 && (norm(l.name).startsWith(norm(o.name).slice(0, -1)) || norm(o.name).startsWith(norm(l.name).slice(0, -1)))
      // A mapped venue and a register site are one hospital when close and
      // alike in name; in central London different hospitals stand 100 m
      // apart (Great Ormond Street and Queen Square).
      const alike = significant(l.name).some((w) => significant(o.name).includes(w))
      const mappedNear = (l.kind === "mapped" || o.kind === "mapped") && (d < 60 || (d < 400 && alike))
      if (sameCode || nameInside || mappedNear) return p
    }
  }
  return null
}
for (const l of [...listings].sort((a, b) => (a.kind === "mapped" ? -1 : 0) - (b.kind === "mapped" ? -1 : 0))) {
  const p = placeOf(l)
  if (p) p.listings.push(l)
  else places.push({ listings: [l] })
}

const merges = curated.merge ?? []
for (const codes of merges) {
  const ps = places.filter((p) => p.listings.some((l) => codes.includes(l.ods) || codes.includes(l.id)))
  for (const extra of ps.slice(1)) {
    ps[0].listings.push(...extra.listings)
    places.splice(places.indexOf(extra), 1)
  }
}

const hospitals = []
for (const p of places) {
  const real = p.listings.filter((l) => !service(l))
  if (!real.length) continue
  // The trust that runs it: the one with most listings here, with a strong
  // lead for a trust named after the hospital and for the one whose mapped
  // venue this is.
  // A trust's clinic at someone else's hospital ("GSTT @ William Harvey",
  // "St Georges at Epsom", outreach) earns nothing.
  const score = new Map()
  const words = new Set(p.listings.filter((l) => !VISITING.test(l.name)).flatMap((l) => significant(l.name)))
  for (const l of p.listings) {
    if (VISITING.test(l.name)) continue
    score.set(l.trust, (score.get(l.trust) ?? 0) + 1 + (l.kind === "mapped" ? 3 : 0))
  }
  for (const t of score.keys()) {
    const tn = norm(trustNames.get(t) ?? "")
    if ([...words].some((w) => tn.includes(` ${w} `))) score.set(t, score.get(t) + 2)
  }
  const forced = p.listings.map((l) => curated.owner?.[l.ods ?? l.id]).find(Boolean)
  const trust = forced ?? [...score].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (!trust) continue
  // The listing to show: the mapped venue, else the trust's own plainest
  // name (no building or wing), else the shortest.
  // (Any trust's listing may name it best: at King's College Hospital the
  // trust's own entries are its dental hospital and dialysis unit.)
  const rep =
    real.find((l) => l.kind === "mapped") ??
    [...real].sort(
      (a, b) =>
        Number(PART.test(a.name)) - Number(PART.test(b.name)) || a.name.length - b.name.length
    )[0]
  const key = rep.kind === "mapped" ? rep.id : rep.ods
  hospitals.push({
    key,
    name: curated.names?.[key] ?? rep.name,
    // A trust's code may differ from the one the venue's subtitle gives.
    trust,
    lat: rep.lat,
    lng: rep.lng,
    mapped: rep.kind === "mapped",
    ownCode: rep.kind === "site" && rep.ods.startsWith(trust),
    others: p.listings.filter((l) => l !== rep).map((l) => l.id ?? l.ods),
  })
}

// Hospitals inside another map: one entry each, opening that map at its
// place, in place of whatever the register filed them as.
const withinCodes = new Set(within.flatMap((w) => w.ods))
for (let i = hospitals.length - 1; i >= 0; i--) if (withinCodes.has(hospitals[i].key)) hospitals.splice(i, 1)
for (const h of hospitals) h.others = h.others.filter((k) => !withinCodes.has(k))
for (const w of within) {
  if (!w.group) continue
  const at = placeIn(w.venue, w.place)
  if (!at) throw new Error(`data/mapped-within.json: ${w.name} names place "${w.place}" in "${w.venue}", which that map does not have`)
  const key = w.ods[0]
  hospitals.push({
    key,
    venue: w.venue,
    place: w.place,
    name: curated.names?.[key] ?? w.name,
    trust: w.trust ?? parents[key],
    lat: at.lat,
    lng: at.lng,
    mapped: true,
    ownCode: false,
    others: [],
  })
}

// ---- groups ----------------------------------------------------------------

const PALETTE = ["#7C4DDB", "#E0533D", "#1A9E8F", "#2A78D6", "#D9801A", "#C2416E", "#3F8F3A", "#5562D6", "#0E8AA8", "#9A5B2E"]
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
const slug = (s) => s.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
const initials = (s) => {
  const words = s.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter((w) => w && !SMALL.has(w.toLowerCase()) && w.toLowerCase() !== "nhs")
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}

// Hand-checked membership for trusts whose register entries are unreliable:
// only hospitals whose names match one of the patterns stay in the group.
const only = Object.fromEntries(Object.entries(curated.groups ?? {}).filter(([, g]) => g.only).map(([c, g]) => [c, g.only.map((r) => new RegExp(r, "i"))]))
// The register alone is not reliable enough to show: it puts Bolton under
// Manchester and Cheltenham under Oxford. So a group is either hand-checked
// (data/hospital-groups.json "only"), with its hospitals Findway does not map
// yet, or made of the hospitals Findway maps, whose trust our own map data
// records.
function belongs(h) {
  if (only[h.trust]) return only[h.trust].some((re) => re.test(h.name))
  return h.mapped && !NOT_HOSPITAL_TRUST.test(trustNames.get(h.trust) ?? "")
}
const byTrust = new Map()
for (const h of hospitals) {
  if (!belongs(h)) continue
  if (!byTrust.has(h.trust)) byTrust.set(h.trust, [])
  byTrust.get(h.trust).push(h)
}

const groups = []
for (const [code, members] of byTrust) {
  if (new Set(members.map((m) => norm(m.name))).size < 2) continue
  const over = curated.groups?.[code] ?? {}
  const name = over.name ?? titleCase(trustNames.get(code) ?? code)
  const short = over.short ?? shortName(name)
  const id = over.id ?? slug(short)
  groups.push({
    id,
    trust: code,
    name,
    short,
    badge: over.badge ?? initials(short),
    color: PALETTE[hash(id) % PALETTE.length],
    aliases: over.aliases ?? [],
    members: [...new Map(members.map((m) => [norm(m.name), m])).values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((m) => ({ key: m.key, ...(m.venue ? { venue: m.venue, place: m.place } : {}), name: m.name, lat: m.lat, lng: m.lng })),
  })
}
groups.sort((a, b) => b.members.length - a.members.length || a.short.localeCompare(b.short))

// Every listing that is not a hospital of its own (a service unit, an
// outreach clinic, another name or building of a hospital already listed):
// left out where hospitals are listed near someone, still found by search.
// Only listings at a hospital that is itself listed are left out: a place
// with nothing but a visiting clinic (the Portland, where UCLH holds
// clinics) stays as the register has it.
const shown = new Set(hospitals.map((h) => h.key))
const mappedIds = new Set(mapped.map((v) => v.id))
const notHospitals = [...new Set(hospitals.flatMap((h) => h.others).filter((k) => k && !shown.has(k) && !mappedIds.has(k)))].sort()

// ---- write -----------------------------------------------------------------

const out = `// GENERATED FILE — do not edit by hand. Written by
// scripts/nhs/build-hospital-groups.mjs from the NHS register, the mapped
// hospitals and data/hospital-groups.json; run it again after either changes.
//
// A group is an NHS trust with two or more hospitals. A member's key is a
// mapped venue's id or a register site's ODS code; a hospital mapped inside
// another map (data/mapped-within.json) also has that map's venue and place.

import type { HospitalGroup } from "../hospital-groups"

export const HOSPITAL_GROUPS: HospitalGroup[] = [
${groups.map((g) => "  " + JSON.stringify(g)).join(",\n")},
]

// Listings that are not a hospital of their own: services, outreach clinics,
// other names and buildings of a listed hospital.
export const NOT_SEPARATE_HOSPITALS: string[] = ${JSON.stringify(notHospitals)}
`
writeFileSync(path.join(ROOT, "src/lib/venues/hospital-groups-data.ts"), out)
console.log(`${groups.length} groups, ${groups.reduce((n, g) => n + g.members.length, 0)} hospitals in groups, ${notHospitals.length} listings folded in or left out`)
if (process.argv.includes("--show")) {
  for (const id of process.argv.slice(process.argv.indexOf("--show") + 1)) {
    const g = groups.find((x) => x.id === id || x.trust === id)
    console.log(g ? `${g.short} (${g.trust}): ${g.members.map((m) => m.name).join(" | ")}` : `${id}: no group`)
  }
}
const unmatched = mapped.filter((v) => !listings.some((l) => l.id === v.id))
if (unmatched.length) console.log("Mapped hospitals with no trust found:", unmatched.map((v) => `${v.id} (${(v.subtitle ?? "").split(" · ")[0]})`).join(", "))
