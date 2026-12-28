// A page of sample basic "entrances and parking" site maps, to look at before
// any are published. Builds them from the grounds saved on this computer (the
// same as grounds-local.mjs --basic, without --apply) and writes one HTML file
// with the maps side by side, each with its hospital, country and the places
// it marks. Publishes nothing.
//
// Run: node scripts/world/preview-basic.mjs                 (12 samples from all countries)
//      node scripts/world/preview-basic.mjs --count 20 --countries DE,US
// Then open basic-samples.html (double-click it).
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { buildCampusVenue } from "./lib/campus.mjs"

const argv = process.argv.slice(2)
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d)
const COUNT = Number(opt("--count", 12))
const only = opt("--countries", "") ? opt("--countries").split(",").map((s) => s.trim().toUpperCase()) : null
const RAW = "data/world/campus-raw"
const LISTS = "data/world/hospitals"
const OUT = opt("--out", "basic-samples.html")

if (!existsSync(RAW)) {
  console.error(`${RAW} not found: run this in the wayfinder folder on the computer that fetched the grounds`)
  process.exit(1)
}

// Every basic map that can be built, grouped by country.
const byCountry = new Map()
const codes = readdirSync(RAW).filter((f) => /^[A-Z]{2}\.json$/.test(f)).map((f) => f.slice(0, 2)).filter((c) => !only || only.includes(c)).sort()
for (const cc of codes) {
  if (!existsSync(`${LISTS}/${cc}.json`)) continue
  const list = JSON.parse(readFileSync(`${LISTS}/${cc}.json`, "utf8"))
  const raw = JSON.parse(readFileSync(`${RAW}/${cc}.json`, "utf8"))
  const rows = new Map(list.hospitals.map((h) => [h.id, h]))
  const maps = []
  for (const [rowId, elements] of Object.entries(raw.hospitals ?? {})) {
    const row = rows.get(rowId)
    if (!row) continue
    let b
    try {
      b = buildCampusVenue({ hospital: row, elements }, { id: `osm-${cc.toLowerCase()}-${rowId.replace(/^osm-/, "")}`, country: cc, basic: true })
    } catch {
      continue
    }
    if (b.venue && b.stats?.basic) maps.push(b)
  }
  if (maps.length) byCountry.set(cc, maps)
}

// A spread: round-robin over the countries with the most, a fixed pick each
// time (so the same page comes out twice running).
const pick = []
const taken = new Set()
const order = [...byCountry.entries()].sort((a, b) => b[1].length - a[1].length)
for (let round = 0; pick.length < COUNT && order.some(([, m]) => m.length > round); round++)
  for (const [cc, maps] of order) {
    if (pick.length >= COUNT) break
    const step = Math.max(1, Math.floor(maps.length / 4))
    const m = maps[(round * step) % maps.length]
    if (m && !taken.has(m.venue.id)) {
      taken.add(m.venue.id)
      pick.push({ ...m, cc })
    }
  }

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const total = [...byCountry.values()].reduce((n, m) => n + m.length, 0)
// The pins, as the app shows them over the map: placed by their position
// within the plan's bounds.
const COLOURS = { exit: "#16a34a", pharmacy: "#7c3aed", canteen: "#ea580c", toilet: "#0891b2", reception: "#2563eb" }
function pins(v) {
  const [[s, w], [n, e]] = v.floorPlans[0].bounds
  return (v.waypoints ?? [])
    .map((p) => {
      const { lat, lng } = p.coordinates
      const x = ((lng - w) / (e - w)) * 100
      const y = ((n - lat) / (n - s)) * 100
      const col = /emergency/i.test(p.name) ? "#dc2626" : COLOURS[p.type] ?? "#475569"
      return `<span class="pin${x > 70 ? " left" : ""}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;--c:${col}"><i></i>${esc(p.name)}</span>`
    })
    .join("")
}
const cards = pick.map((m) => {
  const v = m.venue
  const places = (v.waypoints ?? []).map((w) => w.name)
  const c = v.center ?? {}
  const osm = `https://www.openstreetmap.org/?mlat=${c.lat}&mlon=${c.lng}#map=18/${c.lat}/${c.lng}`
  return `<section>
  <h2>${esc(v.name)}</h2>
  <p class="sub">${esc(m.cc)} · ${esc(v.subtitle)}</p>
  <div class="map">${m.plan}${pins(v)}</div>
  <p><b>Marked:</b> ${places.map(esc).join(", ") || "nothing"}</p>
  <p class="sub">${m.stats.entrances} entrance(s), ${m.stats.facilities} facilities, ${m.stats.pathM} m of paths · <a href="${osm}" target="_blank">open in OpenStreetMap</a></p>
</section>`
})

writeFileSync(
  OUT,
  `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Basic site maps: samples</title>
<style>
body{font-family:system-ui,sans-serif;margin:24px;background:#f1f5f9;color:#0f172a}
h1{font-size:20px} .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:16px}
section{background:#fff;border-radius:10px;padding:14px;box-shadow:0 1px 3px #0002}
h2{font-size:16px;margin:0 0 4px} p{margin:6px 0;font-size:13px} .sub{color:#64748b}
.map{position:relative;border:1px solid #e2e8f0;border-radius:6px;overflow:hidden;background:#fff}
.pin{position:absolute;transform:translate(-6px,-6px);font-size:11px;font-weight:600;color:#0f172a;white-space:nowrap;text-shadow:0 0 3px #fff,0 0 3px #fff}
.pin.left{transform:translate(calc(-100% + 6px),-6px);direction:rtl}
.pin i{display:inline-block;width:12px;height:12px;border-radius:50%;background:var(--c);border:2px solid #fff;box-shadow:0 0 0 1px var(--c);vertical-align:-2px;margin:0 3px}
.map svg{width:100%;height:auto;display:block}
</style></head><body>
<h1>Basic "entrances and parking" site maps: ${pick.length} samples of ${total} that could be built</h1>
<p class="sub">Built from the OpenStreetMap grounds saved on this computer. Nothing here is in the app.</p>
<div class="grid">${cards.join("\n")}</div></body></html>
`
)
console.log(`${total} basic maps could be built across ${byCountry.size} countries.`)
for (const [cc, maps] of order.slice(0, 15)) console.log(`  ${cc}: ${maps.length}`)
console.log(`\n${pick.length} samples written to ${OUT}. Open it (double-click) to look. Nothing was published.`)
