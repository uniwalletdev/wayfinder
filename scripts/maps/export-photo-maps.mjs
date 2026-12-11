#!/usr/bin/env node
// Export the map photos visitors sent ("Snap the hospital map") so each can be
// checked, and built by hand where reading it was not enough
// (data/curated/, scripts/maps/curated-sheet.mjs).
//
// Writes, under the folder given (default: photo-maps-export/):
//   index.json                  one line per photo map: hospital, status, counts
//   <n>-<hospital>-<id>/map.json  what was sent and what Findway read from it
//   <n>-<hospital>-<id>/plan-<i>.<ext>  each photo
//
// Kept out: where the sender's phone was (only how far from the hospital it
// was, as the back office shows it) and who in the back office decided.
//
// Run by .github/workflows/photo-maps-export.yml, which encrypts the folder
// before it leaves the runner. Locally: DATABASE_URL=... node scripts/maps/export-photo-maps.mjs [out]
//
// With --id <uuid>, only that photo map (.github/workflows/map-photo.yml, which
// maps one hospital from its photo on the runner).
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import pg from "pg"

const args = process.argv.slice(2)
const at = args.indexOf("--id")
const ONLY = at >= 0 ? args.splice(at, 2)[1] : null
if (at >= 0 && !/^[0-9a-f-]{36}$/i.test(ONLY ?? "")) {
  console.error("--id needs a photo map's id (a UUID)")
  process.exit(1)
}
const OUT = args[0] || "photo-maps-export"
const url = (process.env.DATABASE_URL || process.env.DATABASE_PUBLIC_URL || "").trim().replace(/^['"]+|['"]+$/g, "")
if (!url) {
  console.error("DATABASE_URL is not set")
  process.exit(1)
}
// The same TLS rule as src/lib/db.ts: Railway's public host needs it, local
// and private hosts refuse it.
const host = (() => { try { return new URL(url).hostname } catch { return "" } })()
const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".railway.internal") || /sslmode=disable/.test(url)
const client = new pg.Client({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } })
await client.connect()

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/gif": "gif" }
const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "hospital"

// Everything but the phone's own coordinates: whether there was a location,
// where it came from and how far from the hospital it was.
function withoutPosition(takenAt) {
  if (!takenAt || typeof takenAt !== "object") return takenAt ?? null
  return { source: takenAt.source ?? null, accuracyM: takenAt.accuracyM ?? null, offM: takenAt.offM ?? null }
}

const { rows } = await client.query(
  `select id::text, venue_id, venue_name, source, status, created_at::text, decided_at::text, note,
          added_places, plans, places, trails, reading
     from public.wf_photo_maps
    ${ONLY ? "where id = $1" : ""}
    order by created_at`,
  ONLY ? [ONLY] : []
)
await client.end()

mkdirSync(OUT, { recursive: true })
const index = []
let photos = 0
rows.forEach((r, n) => {
  const dir = `${String(n + 1).padStart(3, "0")}-${slug(r.venue_name)}-${r.id.slice(0, 8)}`
  mkdirSync(join(OUT, dir), { recursive: true })
  const plans = (Array.isArray(r.plans) ? r.plans : []).map((p, i) => {
    const { imageData, takenAt, ...rest } = p ?? {}
    let file = null
    if (typeof imageData === "string" && imageData) {
      const type = (p.imageType || imageData.match(/^data:([^;,]+)/)?.[1] || "image/jpeg").toLowerCase()
      file = `plan-${i}.${EXT[type] ?? "bin"}`
      writeFileSync(join(OUT, dir, file), Buffer.from(imageData.replace(/^data:[^,]*,/, ""), "base64"))
      photos++
    }
    return { ...rest, file, takenAt: withoutPosition(takenAt) }
  })
  const map = {
    id: r.id,
    venueId: r.venue_id,
    venueName: r.venue_name,
    source: r.source,
    status: r.status,
    createdAt: r.created_at,
    decidedAt: r.decided_at,
    note: r.note,
    addedPlaces: r.added_places,
    plans,
    places: r.places,
    trails: r.trails,
    reading: r.reading,
  }
  writeFileSync(join(OUT, dir, "map.json"), JSON.stringify(map, null, 2) + "\n")
  index.push({
    dir,
    id: r.id,
    venueId: r.venue_id,
    venueName: r.venue_name,
    status: r.status,
    createdAt: r.created_at,
    photos: plans.filter((p) => p.file).length,
    floors: plans.map((p) => p.floor),
    places: Array.isArray(r.places) ? r.places.length : 0,
    trails: Array.isArray(r.trails) ? r.trails.length : 0,
  })
})
writeFileSync(join(OUT, "index.json"), JSON.stringify(index, null, 2) + "\n")

// Counts only: the run's log is public.
const by = (k) => index.filter((x) => x.status === k).length
console.log(`${index.length} photo map(s): ${by("pending")} waiting, ${by("approved")} approved, ${by("rejected")} rejected; ${photos} photo(s)`)
