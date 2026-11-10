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
const ONLY = opt("--only", "").split(",").map((s) => s.trim()).filter(Boolean)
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

function candidates() {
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
    else if (!plans.length) skip = "no usable plan image"
    else if ((venue.waypoints ?? []).length < MIN_PLACES) skip = `fewer than ${MIN_PLACES} places`
    else if (!INCLUDE_JUNK && src.length && src.every((s) => JUNK.some((w) => `${s.slug} ${s.url}`.toLowerCase().includes(w))))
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
  if (!actions.size) stop(`${LEDGER} lists nothing to undo.`)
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
  const stamp = `# emptied by --undo on ${new Date().toISOString()}\n`
  writeFileSync(LEDGER, stamp)
  if (existsSync(BACKUP)) writeFileSync(BACKUP, "")
  console.log(`Done: removed ${added.length}, restored ${restorable.length}. The maps this script touched are back as they were.`)
}

async function main() {
  if (APPLY && !UNDO && !ALL && LIMIT === null && !ONLY.length)
    stop("--apply needs a batch size: --limit 10 for a first batch, --only <ids>, or --all.")

  const client = await connect()
  if (!client && (APPLY || UNDO)) stop("no DATABASE_URL. Add a line DATABASE_URL=<your Railway Postgres URL> to the .env file in this folder.")
  try {
    if (UNDO) return await undo(client)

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
      for (const c of list) c.existing = existing.get(c.venue.id)
      const haveRow = new Set(
        (await client.query("select country || '/' || id as k from public.world_hospitals where (country || '/' || id) = any($1::text[])", [rows.map((c) => `${c.row.country}/${c.row.id}`)]).catch(() => ({ rows: [] }))).rows.map((r) => r.k)
      )
      for (const c of list) {
        if (c.skip) continue
        if (!haveRow.has(`${c.row.country}/${c.row.id}`)) c.skip = "hospital not listed in the live app"
        else if (haveVenue.has(c.venue.id) && !REPLACE) c.skip = "already has a map in the app (--replace to overwrite)"
        else c.replacing = haveVenue.has(c.venue.id)
      }
    }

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
