// How many hospitals have a map in the live app, by country and by kind.
// Read-only unless --fix is given.
//   indoor  a map of the inside (wards, departments, floors)
//   campus  a map of the site: the buildings, entrances and car parks
// The NHS hospitals mapped from the trusts' own maps are in the app's code
// (src/lib/venues), not in this database: counted from catalog-data.ts.
//
// It also finds hospitals that have a map but that the app shows as "location
// only" (their "mapped" flag is off), and maps with no places at all.
// --fix turns those hospitals' flag on, so the app opens their map.
//
// Run: node scripts/world/app-counts.mjs [--fix]   (reads DATABASE_URL from .env)
import { existsSync, readFileSync } from "fs"
import pg from "pg"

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

const url = databaseUrl()
if (!url) {
  console.error("No DATABASE_URL (in .env or the environment).")
  process.exit(1)
}
const local = /localhost|127\.0\.0\.1/.test(url)
const client = new pg.Client({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } })
await client.connect()
try {
  const { rows } = await client.query(`
    select v.country,
           count(*) filter (where v.kind = 'indoor')::int as indoor,
           count(*) filter (where v.kind <> 'indoor')::int as campus,
           count(*) filter (where (select count(*) from public.world_plans p where p.venue_id = v.id) > 1)::int as floors
      from public.world_venues v group by v.country order by count(*) desc`)
  const listed = new Map(
    (await client.query("select country, count(*)::int as n from public.world_hospitals group by country")).rows.map((r) => [r.country, r.n])
  )
  const pad = (s, n) => String(s).padStart(n)
  console.log(`\nMaps in the live app (world database)\n`)
  console.log(`country  hospitals   indoor   campus   all maps   with 2+ floors`)
  const t = { listed: 0, indoor: 0, campus: 0, floors: 0 }
  for (const r of rows) {
    const n = listed.get(r.country) ?? 0
    t.listed += n; t.indoor += r.indoor; t.campus += r.campus; t.floors += r.floors
    console.log(`${r.country.padEnd(7)}${pad(n, 11)}${pad(r.indoor, 9)}${pad(r.campus, 9)}${pad(r.indoor + r.campus, 11)}${pad(r.floors, 17)}`)
  }
  console.log(`${"total".padEnd(7)}${pad(t.listed, 11)}${pad(t.indoor, 9)}${pad(t.campus, 9)}${pad(t.indoor + t.campus, 11)}${pad(t.floors, 17)}`)

  // A venue's hospital row is osm-<id> in its country; the venue is osm-<cc>-<id>.
  const hidden = (await client.query(`
    select h.country, h.id, h.name from public.world_hospitals h
      join public.world_venues v on v.id = 'osm-' || lower(h.country) || '-' || substring(h.id from 5)
     where not h.mapped`)).rows
  const empty = (await client.query(`
    select count(*)::int as n from public.world_venues
     where jsonb_array_length(coalesce(venue->'waypoints', '[]'::jsonb)) = 0`)).rows[0].n
  const orphans = (await client.query(`
    select count(*)::int as n from public.world_venues v
     where not exists (select 1 from public.world_hospitals h
                        where v.id = 'osm-' || lower(h.country) || '-' || substring(h.id from 5))`)).rows[0].n
  console.log(`\nHospitals with a map that the app shows as "location only": ${hidden.length}`)
  for (const h of hidden.slice(0, 15)) console.log(`  ${h.country}  ${h.name}`)
  if (hidden.length > 15) console.log(`  … and ${hidden.length - 15} more`)
  console.log(`Maps with no places at all: ${empty}`)
  console.log(`Maps whose hospital is not in the app's list (not shown): ${orphans}`)
  if (hidden.length && process.argv.includes("--fix")) {
    await client.query("begin")
    try {
    await client.query(`
      update public.world_hospitals h set mapped = true
        from public.world_venues v
       where v.id = 'osm-' || lower(h.country) || '-' || substring(h.id from 5) and not h.mapped`)
    await client.query(`
      update public.world_countries c set mapped = (select count(*)::int from public.world_hospitals h where h.country = c.country and h.mapped), updated_at = now()`)
    await client.query("commit")
    } catch (err) {
      await client.query("rollback")
      throw err
    }
    console.log(`Fixed: those ${hidden.length} hospital(s) now open their map in the app.`)
  } else if (hidden.length) {
    console.log(`To show their maps:  node scripts/world/app-counts.mjs --fix`)
  }
} finally {
  await client.end()
}

const catalog = "src/lib/venues/catalog-data.ts"
if (existsSync(catalog)) {
  const n = (readFileSync(catalog, "utf8").match(/^\s*\{"id":"/gm) ?? []).length
  console.log(`\nNHS hospitals mapped from the trusts' own maps (in the app's code, on this computer's copy): ${n}`)
}
