// Put one country's hospital list into the live app (world_hospitals), and
// nothing else: no venues, no maps. Made for the UK's hospitals outside the
// NHS register (scripts/world/uk-non-nhs.mjs), which the app lists after the
// NHS ones (src/lib/venues/catalog.ts); it works for any country whose list
// is in data/world/hospitals/<CC>.json.
//
// The country's rows are replaced whole in one transaction. A hospital that
// already has a map in the app keeps it: "mapped" is worked out again from
// world_venues. Maps for hospitals no longer listed are left alone.
//
// Preview by default; --apply writes.
//   node scripts/world/publish-hospital-list.mjs --country GB
//   node scripts/world/publish-hospital-list.mjs --country GB --apply
import { existsSync, readFileSync } from "fs"
import pg from "pg"

const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null)
const CC = (arg("--country") ?? "").toUpperCase()
const APPLY = process.argv.includes("--apply")
if (!/^[A-Z]{2}$/.test(CC)) {
  console.error("Say which country: --country GB")
  process.exit(1)
}
const file = `data/world/hospitals/${CC}.json`
if (!existsSync(file)) {
  console.error(`${file} not found.`)
  process.exit(1)
}
const doc = JSON.parse(readFileSync(file, "utf8"))
if (CC === "GB" && !doc.nonNhsOnly) {
  console.error(`${file} is the full OpenStreetMap list, NHS hospitals included. Run node scripts/world/uk-non-nhs.mjs first.`)
  process.exit(1)
}
const rows = (doc.hospitals ?? []).filter((h) => h.id && h.name && Number.isFinite(h.lat) && Number.isFinite(h.lng))
const names = existsSync("data/world/countries.json") ? JSON.parse(readFileSync("data/world/countries.json", "utf8")) : {}
const countryName = names[CC] ?? (CC === "GB" ? "United Kingdom" : CC)
console.log(`${countryName}: ${rows.length} hospitals in ${file}`)
for (const h of rows.slice(0, 15)) console.log(`  ${h.name}${h.city ? ` (${h.city})` : ""}`)
if (rows.length > 15) console.log(`  … and ${rows.length - 15} more`)
if (!rows.length) process.exit(0)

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
  console.error("\nNo DATABASE_URL (in the environment or .env): nothing can be checked or written.")
  process.exit(1)
}
const host = (() => { try { return new URL(url).hostname } catch { return "" } })()
const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".railway.internal") || /sslmode=disable/.test(url)
const client = new pg.Client({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } })
await client.connect()
await client.query(readFileSync(new URL("../../db/migrations/0005_world.sql", import.meta.url), "utf8"))

const now = (await client.query("select count(*)::int n from public.world_hospitals where country = $1", [CC])).rows[0].n
console.log(`\nIn the app now: ${now} ${countryName} hospital(s) from this list. After: ${rows.length}.`)
if (!APPLY) {
  console.log("Nothing changed. Run again with --apply to put this list in the app.")
  await client.end()
  process.exit(0)
}

await client.query("begin")
try {
  await client.query("delete from public.world_hospitals where country = $1", [CC])
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400)
    const values = []
    const params = []
    chunk.forEach((h, j) => {
      const b = j * 10
      values.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10})`)
      params.push(CC, h.id, h.name, h.lat, h.lng, h.city ?? null, h.street ?? null, h.postcode ?? null, h.operator ?? null, !!h.emergency)
    })
    await client.query(
      `insert into public.world_hospitals (country, id, name, lat, lng, city, street, postcode, operator, emergency) values ${values.join(",")}`,
      params
    )
  }
  await client.query(
    `update public.world_hospitals h set mapped = exists (select 1 from public.world_venues v where v.id = 'osm-' || lower(h.country) || '-' || substr(h.id, 5))
      where h.country = $1`,
    [CC]
  )
  const mapped = (await client.query("select count(*)::int n from public.world_hospitals where country = $1 and mapped", [CC])).rows[0].n
  await client.query(
    `insert into public.world_countries (country, name, hospitals, mapped, generated_at, updated_at) values ($1, $2, $3, $4, $5, now())
     on conflict (country) do update set name = excluded.name, hospitals = excluded.hospitals, mapped = excluded.mapped, generated_at = excluded.generated_at, updated_at = now()`,
    [CC, countryName, rows.length, mapped, doc.generatedAt ?? new Date().toISOString()]
  )
  await client.query("commit")
  console.log(`Done: ${rows.length} ${countryName} hospitals are in the app (${mapped} with a map).`)
} catch (err) {
  await client.query("rollback")
  console.error(`Nothing changed: ${err.message}`)
  process.exitCode = 1
}
await client.end()
