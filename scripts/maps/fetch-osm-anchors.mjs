#!/usr/bin/env node
// Fetch what OpenStreetMap has around a hospital, to place its map on:
// buildings (named, or inside the hospital's site) with their outlines, the
// site itself, entrances, named roads and paths, car parks and bus stops.
// Written to data/osm-anchors/<slug>.json for scripts/maps/curated-sheet.mjs
// configs to take control points from.
//
// It asks Overpass first. The cloud machines Findway is built on cannot reach
// Overpass, but can reach OpenStreetMap's main API when their network allows
// api.openstreetmap.org: that is asked when Overpass fails, or straight away
// with --api. The main API hands over everything in a box, so the same
// features are picked out of it here. Needs Node 18 or later:
//
//   node scripts/maps/fetch-osm-anchors.mjs              every hospital in targets.json
//   node scripts/maps/fetch-osm-anchors.mjs guys-hospital  just these
//   node scripts/maps/fetch-osm-anchors.mjs --api university-college-hospital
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

// ── OpenStreetMap's main API ────────────────────────────────────────────────
// Everything inside a box, as nodes, ways and relations. A box with too many
// nodes is refused (400), so it is split in four until each part is small
// enough.
async function mapBox([s, w, n, e], depth = 0) {
  const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${w},${s},${e},${n}`
  process.stdout.write(`\n  asking api.openstreetmap.org${depth ? ` (part, level ${depth})` : ""}... `)
  const res = await fetch(url, { headers: { "User-Agent": "findway-map-anchors/1.0" }, signal: AbortSignal.timeout(120_000) })
  if (res.ok) return (await res.json()).elements ?? []
  if (res.status === 400 && depth < 3) {
    const mlat = (s + n) / 2, mlng = (w + e) / 2
    const parts = [[s, w, mlat, mlng], [s, mlng, mlat, e], [mlat, w, n, mlng], [mlat, mlng, n, e]]
    const out = []
    for (const b of parts) out.push(...(await mapBox(b, depth + 1)))
    return out
  }
  throw new Error(`api.openstreetmap.org answered ${res.status}`)
}

function insideRing(p, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j]
    if (yi > p[0] !== yj > p[0] && p[1] < ((xj - xi) * (p[0] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

// The same picks as the Overpass query below, out of a box of raw elements:
// elements with Overpass's `geometry` / member geometry filled in, so
// feature() reads them alike.
async function fromMainApi(lat, lng, R) {
  const dLat = R / 111_320, dLng = R / (111_320 * Math.cos((lat * Math.PI) / 180))
  const raw = await mapBox([lat - dLat, lng - dLng, lat + dLat, lng + dLng])
  const nodes = new Map(), ways = new Map()
  for (const el of raw) if (el.type === "node") nodes.set(el.id, el)
  for (const el of raw) if (el.type === "way") ways.set(el.id, { ...el, geometry: (el.nodes ?? []).map((id) => nodes.get(id)).filter(Boolean).map((n) => ({ lat: n.lat, lon: n.lon })) })
  const rels = raw.filter((el) => el.type === "relation").map((el) => ({ ...el, members: (el.members ?? []).map((m) => ({ ...m, geometry: m.type === "way" ? ways.get(m.ref)?.geometry : undefined })) }))
  const all = [...[...nodes.values()].filter((n) => n.tags), ...ways.values(), ...rels]
  const near = (el) => {
    const pts = el.type === "node" ? [{ lat: el.lat, lon: el.lon }] : el.geometry ?? el.members.flatMap((m) => m.geometry ?? [])
    const kx = 111_320 * Math.cos((lat * Math.PI) / 180)
    return pts.some((p) => Math.hypot((p.lat - lat) * 111_320, (p.lon - lng) * kx) <= R)
  }
  const t = (el) => el.tags ?? {}
  const sites = all.filter((el) => (t(el).amenity === "hospital" || t(el).healthcare === "hospital") && near(el))
  const rings = sites.flatMap((el) => (el.type === "way" ? [el.geometry] : el.type === "relation" ? el.members.filter((m) => m.role !== "inner" && m.geometry).map((m) => m.geometry) : [])).filter((g) => g && g.length > 3).map((g) => g.map((p) => [p.lat, p.lon]))
  const onSite = (el) => {
    const pts = el.type === "node" ? [[el.lat, el.lon]] : (el.geometry ?? el.members.flatMap((m) => m.geometry ?? [])).map((p) => [p.lat, p.lon])
    if (!pts.length) return false
    const c = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length]
    return rings.some((r) => insideRing(c, r))
  }
  const keep = all.filter((el) => {
    const g = t(el)
    if (sites.includes(el)) return true
    if (g.building && el.type !== "node" && (onSite(el) || (g.name && near(el)))) return true
    if (g.entrance && el.type === "node" && (onSite(el) || near(el))) return true
    if (el.type === "way" && g.highway && g.name && near(el)) return true
    if (g.amenity === "parking" && near(el)) return true
    if (el.type === "node" && (g.highway === "bus_stop" || g.public_transport === "platform") && near(el)) return true
    if (/^(pharmacy|cafe|restaurant|information)$/.test(g.amenity ?? "") && near(el)) return true
    return false
  })
  return { elements: keep }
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
const API_ONLY = process.argv.includes("--api")
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"))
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
    let data
    if (!API_ONLY) {
      try {
        data = await overpass(query)
      } catch (err) {
        process.stdout.write(`\n  Overpass failed (${err.message}); trying the main API`)
      }
    }
    data ??= await fromMainApi(lat, lng, R)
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
