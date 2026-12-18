// Site maps of hospital grounds from OpenStreetMap (named buildings, entrances,
// car parks, paths: scripts/world/lib/campus.mjs), built and published from
// this computer, one country at a time, with no time limit.
//
// The World hospital data workflow does the same on GitHub, but its runner
// stops at five and a half hours, and the whole world never fits: since
// October every run was cut off before it published, so only the 14 countries
// of its quick sample ever got site maps. grounds.cmd runs this instead.
//
// Safe next to the hospitals' own maps (publish-site-plans.mjs):
//   - it writes to data/world/grounds-out/, never to public/world/venues/ (where
//     the maps built from hospitals' PDFs and pictures live), and deletes nothing;
//   - a hospital with one of those maps on this computer is skipped;
//   - in the app it adds a site map only where the hospital has no map, or
//     refreshes a site map that came from OpenStreetMap; any other map is left
//     exactly as it is;
//   - hospital rows are added where missing, never changed or removed.
// Every map it adds is recorded in published-grounds.txt; --undo --apply takes
// them out again (only those still OpenStreetMap site maps).
//
// Reads data/world/hospitals/<CC>.json (fetch-hospitals.mjs) and
// data/world/campus-raw/<CC>.json (fetch-campus.mjs).
//
// Run: node scripts/world/grounds-local.mjs --countries IN,BR          (build and count)
//      node scripts/world/grounds-local.mjs --countries IN,BR --apply  (and publish)
//      node scripts/world/grounds-local.mjs --undo --apply              (take back what it added)
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { buildCampusVenue } from "./lib/campus.mjs"

const argv = process.argv.slice(2)
const flag = (n) => argv.includes(n)
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d)
const APPLY = flag("--apply")
const UNDO = flag("--undo")
const COUNTRIES = (opt("--countries", "") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean)

const HOSPITALS = "data/world/hospitals"
const CAMPUS_RAW = "data/world/campus-raw"
const SITE_PLAN_VENUES = "public/world/venues"
const OUT = "data/world/grounds-out"
const LEDGER = "published-grounds.txt"
// How a site map built from OpenStreetMap names itself (campus.mjs).
const OSM_SITE_MAP = "%Site map from OpenStreetMap%"

const appId = (country, rowId) => `osm-${country.toLowerCase()}-${rowId.replace(/^osm-/, "")}`
const stop = (msg) => {
  console.error(`\nStopped: ${msg}\n`)
  process.exit(1)
}

function databaseUrl() {
  let url = process.env.DATABASE_URL || process.env.DATABASE_PUBLIC_URL || ""
  if (!url && existsSync(".env")) {
    for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?(DATABASE_URL|DATABASE_PUBLIC_URL)\s*=\s*(.*)$/)
      if (m && !url) url = m[2]
    }
  }
  return url.trim().replace(/^['"]+|['"]+$/g, "")
}

async function connect() {
  const url = databaseUrl()
  if (!url) stop("DATABASE_URL is not set (in the environment or .env): nothing can be published")
  const pg = (await import("pg")).default
  const host = (() => { try { return new URL(url).hostname } catch { return "" } })()
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".railway.internal") || /sslmode=disable/.test(url)
  const client = new pg.Client({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } })
  await client.connect()
  await client.query(readFileSync(new URL("../../db/migrations/0005_world.sql", import.meta.url), "utf8"))
  return client
}

// Build one country's site maps. Returns null when its grounds are not in.
export function buildCountry(country, { generatedAt = new Date().toISOString() } = {}) {
  const listPath = `${HOSPITALS}/${country}.json`
  const rawPath = `${CAMPUS_RAW}/${country}.json`
  if (!existsSync(listPath)) return { country, note: "no hospital list" }
  if (!existsSync(rawPath)) return { country, note: "no grounds fetched" }
  const list = JSON.parse(readFileSync(listPath, "utf8"))
  const raw = JSON.parse(readFileSync(rawPath, "utf8"))
  // Part of a country's grounds missing (some map squares the server did not
  // answer) is no reason to hold back the rest: this only ever adds maps, so
  // the hospitals whose grounds are in get theirs now and the others on a
  // later run, which asks only for the missing squares.
  const partial = raw.complete === false
  const rows = new Map(list.hospitals.map((h) => [h.id, h]))
  const built = []
  const refused = {}
  let hasOwnMap = 0
  for (const [rowId, elements] of Object.entries(raw.hospitals ?? {})) {
    const row = rows.get(rowId)
    if (!row) continue
    const id = appId(country, rowId)
    if (existsSync(`${SITE_PLAN_VENUES}/${id}.json`)) { hasOwnMap++; continue }
    let b
    try {
      b = buildCampusVenue({ hospital: row, elements }, { id, country, generatedAt })
    } catch (err) {
      b = { reason: `build error: ${err.message}` }
    }
    if (!b.venue) {
      const why = String(b.reason).replace(/\d+/g, "n")
      refused[why] = (refused[why] ?? 0) + 1
      continue
    }
    built.push({ row, venue: b.venue, plan: b.plan })
  }
  return { country, name: list.name, list: list.hospitals, built, refused, hasOwnMap, partial, withGrounds: Object.keys(raw.hospitals ?? {}).length }
}

function rowOf(h) {
  return [h.id, h.name, h.lat, h.lng, h.city ?? null, h.street ?? null, h.postcode ?? null, h.operator ?? null, !!h.emergency]
}

async function publishCountry(client, r) {
  const added = []
  let refreshed = 0
  let keptOther = 0
  await client.query("begin")
  try {
    // The country and its hospitals, where missing. Nothing already there is changed.
    await client.query(
      `insert into public.world_countries (country, name, hospitals, mapped, generated_at, updated_at) values ($1, $2, $3, 0, now(), now())
       on conflict (country) do nothing`,
      [r.country, r.name ?? null, r.list.length]
    )
    for (let i = 0; i < r.list.length; i += 500) {
      const slice = r.list.slice(i, i + 500)
      const values = []
      const params = []
      slice.forEach((h, j) => {
        const b = j * 10
        values.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},false,now())`)
        params.push(r.country, ...rowOf(h))
      })
      await client.query(
        `insert into public.world_hospitals (country, id, name, lat, lng, city, street, postcode, operator, emergency, mapped, updated_at)
         values ${values.join(",")} on conflict (country, id) do nothing`,
        params
      )
    }
    for (const b of r.built) {
      const had = (await client.query("select kind, venue->>'subtitle' as subtitle from public.world_venues where id = $1", [b.venue.id])).rows[0]
      const ours = had && had.kind === "campus" && /Site map from OpenStreetMap/.test(had.subtitle ?? "")
      if (had && !ours) { keptOther++; continue }
      const w = await client.query(
        `insert into public.world_venues (id, country, kind, venue, updated_at) values ($1, $2, 'campus', $3::jsonb, now())
         on conflict (id) do update set venue = excluded.venue, updated_at = now()
           where public.world_venues.kind = 'campus' and public.world_venues.venue->>'subtitle' like $4`,
        [b.venue.id, r.country, JSON.stringify(b.venue), OSM_SITE_MAP]
      )
      if (!w.rowCount) { keptOther++; continue }
      await client.query(
        `insert into public.world_plans (venue_id, plan_id, svg) values ($1, 'site', $2)
         on conflict (venue_id, plan_id) do update set svg = excluded.svg`,
        [b.venue.id, b.plan]
      )
      await client.query("update public.world_hospitals set mapped = true where country = $1 and id = $2", [r.country, b.row.id])
      if (had) refreshed++
      else added.push(b)
    }
    await client.query(
      `update public.world_countries set hospitals = (select count(*)::int from public.world_hospitals where country = $1),
         mapped = (select count(*)::int from public.world_hospitals where country = $1 and mapped), updated_at = now()
       where country = $1`,
      [r.country]
    )
    await client.query("commit")
  } catch (err) {
    await client.query("rollback")
    throw err
  }
  if (added.length) {
    if (!existsSync(LEDGER)) writeFileSync(LEDGER, "# site maps added by scripts/world/grounds-local.mjs; --undo --apply takes them out\n")
    const at = new Date().toISOString()
    appendFileSync(LEDGER, added.map((b) => `${b.venue.id}\t${r.country}\t${b.row.id}\t${b.venue.name}\t${at}\n`).join(""))
  }
  return { added: added.length, refreshed, keptOther }
}

async function undo() {
  if (!existsSync(LEDGER)) stop(`${LEDGER} not found: this script has added nothing from this folder`)
  const lines = readFileSync(LEDGER, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"))
  const only = new Set(COUNTRIES)
  const todo = lines.filter(([, cc]) => !only.size || only.has(cc))
  console.log(`${todo.length} site map(s) recorded in ${LEDGER}${only.size ? ` for ${[...only].join(", ")}` : ""}`)
  if (!APPLY) return console.log("Preview only. Add --apply to take them out of the app.")
  const client = await connect()
  let n = 0
  const countries = new Set()
  try {
    for (const [id, cc, rowId] of todo) {
      const d = await client.query("delete from public.world_venues where id = $1 and kind = 'campus' and venue->>'subtitle' like $2", [id, OSM_SITE_MAP])
      if (d.rowCount) {
        n++
        countries.add(cc)
        await client.query("update public.world_hospitals set mapped = false where country = $1 and id = $2", [cc, rowId])
      }
    }
    for (const cc of countries)
      await client.query("update public.world_countries set mapped = (select count(*)::int from public.world_hospitals where country = $1 and mapped) where country = $1", [cc])
  } finally {
    await client.end()
  }
  const left = lines.filter((l) => !todo.includes(l))
  writeFileSync(LEDGER, "# site maps added by scripts/world/grounds-local.mjs; --undo --apply takes them out\n" + left.map((l) => l.join("\t") + "\n").join(""))
  console.log(`Taken out: ${n} site map(s).`)
}

async function main() {
  if (UNDO) return undo()
  if (!COUNTRIES.length) stop("say which countries, e.g. --countries IN,BR")
  const client = APPLY ? await connect() : null
  let total = 0
  try {
    for (const country of COUNTRIES) {
      const r = buildCountry(country)
      if (!r.built) {
        console.log(`${country}: ${r.note}; nothing built`)
        // grounds.ps1 marks a country done only when it built from all its
        // grounds (exit 0).
        if (r.note !== "no hospital list") process.exitCode = 3
        continue
      }
      // The files, for a look before or after publishing.
      rmSync(`${OUT}/${country}`, { recursive: true, force: true })
      mkdirSync(`${OUT}/${country}`, { recursive: true })
      for (const b of r.built) {
        writeFileSync(`${OUT}/${country}/${b.venue.id}.json`, JSON.stringify(b.venue) + "\n")
        writeFileSync(`${OUT}/${country}/${b.venue.id}.svg`, b.plan)
      }
      const refused = Object.entries(r.refused).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${v} ${k}`).join("; ")
      console.log(`${country}: ${r.list.length} hospitals, ${r.withGrounds} with grounds in OpenStreetMap, ${r.built.length} site maps built${r.hasOwnMap ? `, ${r.hasOwnMap} skipped (map from the hospital's own website)` : ""}${refused ? ` | not enough on the grounds: ${refused}` : ""}`)
      total += r.built.length
      if (client) {
        const p = await publishCountry(client, r)
        console.log(`${country}: in the app now: ${p.added} added, ${p.refreshed} refreshed${p.keptOther ? `, ${p.keptOther} left alone (the app has another map for them)` : ""}`)
      }
      if (r.partial) {
        console.log(`${country}: some of its grounds are still to fetch; a later run adds the rest`)
        // grounds.ps1: built, but not done (exit 4), so the country comes round again.
        if (!process.exitCode) process.exitCode = 4
      }
    }
  } finally {
    if (client) await client.end()
  }
  console.log(`\n${total} site map(s) built${APPLY ? "" : " (preview: add --apply to publish)"}. Files: ${OUT}/`)
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("grounds-local.mjs")) main().catch((err) => stop(err.message))
