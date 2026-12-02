#!/usr/bin/env node
// Fetch what OpenStreetMap has around a hospital, to place its map on:
// buildings (named, or inside the hospital's site) with their outlines, the
// site itself, entrances, named roads and paths, car parks and bus stops.
// Written to data/osm-anchors/<slug>.json for scripts/maps/curated-sheet.mjs
// configs to take control points from.
//
// The cloud machines Findway is built on cannot reach OpenStreetMap's servers,
// so this is meant to be run on a computer that can (needs Node 18 or later):
//
//   node scripts/maps/fetch-osm-anchors.mjs              every hospital in targets.json
//   node scripts/maps/fetch-osm-anchors.mjs guys-hospital  just these
//
// Data © OpenStreetMap contributors, available under the Open Database Licence.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const DIR = join(ROOT, "data", "osm-anchors")
const SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
const KEEP = /^(name|ref|building|entrance|amenity|healthcare|highway|public_transport|parking|level|wheelchair|addr:.*)$/
const r6 = (n) => Number(n.toFixed(6))
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms))

async function overpass(query) {
  let last
  for (const url of SERVERS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        process.stdout.write(`\n  asking ${new URL(url).host}${attempt ? " again" : ""}... `)
        // OpenStreetMap's servers can be slow when busy, but never this slow:
        // a request that has not answered in two minutes is given up.
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "findway-map-anchors/1.0" }, body: "data=" + encodeURIComponent(query), signal: AbortSignal.timeout(120_000) })
        if (res.ok) return await res.json()
        last = `${url} answered ${res.status}`
        if (res.status !== 429 && res.status !== 504) break
      } catch (err) {
        last = `${url}: ${err.name === "TimeoutError" ? "no answer in 2 minutes" : err.message}`
        process.stdout.write(last)
      }
      await pause(8000)
    }
  }
  throw new Error(last)
}

function kindOf(t) {
  if (t.amenity === "hospital" || t.healthcare === "hospital") return "site"
  if (t.entrance) return "entrance"
  if (t.highway === "bus_stop" || t.public_transport === "platform") return "stop"
  if (t.amenity === "parking") return "parking"
  if (t.building) return "building"
  if (t.highway) return "road"
  return "amenity"
}

function feature(el) {
  const tags = Object.fromEntries(Object.entries(el.tags ?? {}).filter(([k]) => KEEP.test(k)))
  let geometry = []
  if (el.type === "node") geometry = [[el.lat, el.lon]]
  else if (el.geometry) geometry = el.geometry.map((p) => [p.lat, p.lon])
  else if (el.members) geometry = el.members.flatMap((m) => (m.geometry ?? []).map((p) => [p.lat, p.lon]))
  if (!geometry.length) return null
  // Roads: every fourth point is plenty to find a junction or a kerb line.
  const kind = kindOf(el.tags ?? {})
  if (kind === "road" && geometry.length > 8) geometry = geometry.filter((_, i) => i % 4 === 0 || i === geometry.length - 1)
  const lat = geometry.reduce((s, p) => s + p[0], 0) / geometry.length
  const lng = geometry.reduce((s, p) => s + p[1], 0) / geometry.length
  return { kind, osm: `${el.type}/${el.id}`, name: tags.name ?? null, tags, centroid: [r6(lat), r6(lng)], geometry: geometry.map(([a, b]) => [r6(a), r6(b)]) }
}

const targets = JSON.parse(readFileSync(join(DIR, "targets.json"), "utf8"))
const only = process.argv.slice(2)
mkdirSync(DIR, { recursive: true })
for (const h of targets.hospitals.filter((t) => !only.length || only.includes(t.slug))) {
  const [lat, lng] = h.at
  const R = h.radiusM ?? targets.radiusM ?? 450
  const around = `(around:${R},${lat},${lng})`
  const query = `[out:json][timeout:90];
(nwr${around}[amenity=hospital]; nwr${around}[healthcare=hospital];)->.sites;
.sites map_to_area->.siteArea;
(
  .sites;
  way(area.siteArea)[building];
  relation(area.siteArea)[building];
  node(area.siteArea)[entrance];
  way${around}[building][name];
  relation${around}[building][name];
  node${around}[entrance];
  way${around}[highway][name];
  nwr${around}[amenity=parking];
  node${around}[highway=bus_stop];
  node${around}[public_transport=platform];
  nwr${around}[amenity~"^(pharmacy|cafe|restaurant|information)$"];
);
out tags geom;`
  process.stdout.write(`${h.name}: `)
  try {
    const data = await overpass(query)
    const features = (data.elements ?? []).map(feature).filter(Boolean)
    const counts = features.reduce((c, f) => ((c[f.kind] = (c[f.kind] ?? 0) + 1), c), {})
    writeFileSync(join(DIR, `${h.slug}.json`), JSON.stringify({ slug: h.slug, name: h.name, center: h.at, fetchedAt: new Date().toISOString(), attribution: "© OpenStreetMap contributors, ODbL 1.0", features }) + "\n")
    console.log(`\n  saved: ${JSON.stringify(counts)}`)
  } catch (err) {
    console.log(`failed: ${err.message}`)
  }
  await pause(5000)
}
console.log(`\nDone. The files are in ${DIR}`)
