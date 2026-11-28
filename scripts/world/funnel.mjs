// Where a country's hospitals drop out on the way to a map, step by step, so
// the next effort goes where the most are lost. Reads only local files.
//
// Run: node scripts/world/funnel.mjs --country US
import { existsSync, readdirSync, readFileSync } from "fs"
import { sitesOf } from "./lib/plans.mjs"

const i = process.argv.indexOf("--country")
const CC = (i > -1 ? process.argv[i + 1] : "US").toUpperCase()
const cc = CC.toLowerCase()
const read = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : d)
const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : "-")
const line = (label, n, of) => console.log(`  ${label.padEnd(58)} ${String(n).padStart(6)}  ${of === undefined ? "" : pct(n, of)}`)
const count = (xs, key) => xs.reduce((m, x) => ((m[key(x)] = (m[key(x)] ?? 0) + 1), m), {})

const hospitals = read(`data/world/hospitals/${CC}.json`, { hospitals: [] }).hospitals ?? []
const sites = sitesOf(hospitals)
const disc = read("data/world/plan-candidates.json", { candidates: [], crawled: {} })
const outcomes = sites.map((s) => disc.crawled?.[s.origin] ?? "not crawled")
const byOutcome = count(outcomes, (o) => o)
const okSites = sites.filter((s) => (disc.crawled?.[s.origin] ?? "") === "ok")
const cands = (disc.candidates ?? []).filter((c) => c.country === CC)
const hospWithCand = new Set(cands.filter((c) => c.hospitalId).map((c) => c.hospitalId))
const sitesWithCand = new Set(cands.map((c) => c.website))
const unattributed = cands.filter((c) => !c.hospitalId)
const sources = read(`data/world/plan-sources-${cc}.json`, { sources: [] }).sources ?? []
const downloaded = sources.filter((s) => s.sha256)
const rejected = (read("data/world/plan-rejected.json", { rejections: [] }).rejections ?? []).filter((r) => r.countryCode === CC)
const venues = existsSync("public/world/venues") ? readdirSync("public/world/venues").filter((f) => f.startsWith(`osm-${cc}-`)) : []

console.log(`\n${CC}: from hospital to map\n`)
line("hospitals in the list", hospitals.length)
line("  ...with a website to search", hospitals.filter((h) => h.website || h.moreWebsites?.length).length, hospitals.length)
line("       its own, from OpenStreetMap", hospitals.filter((h) => h.website && !h.websiteFrom).length, hospitals.length)
line("       its own, from Wikidata", hospitals.filter((h) => h.websiteFrom === "wikidata").length, hospitals.length)
line("       its health system's (Wikidata), as one more to search", hospitals.filter((h) => h.websiteFrom === "health-system" || h.moreWebsites?.length).length, hospitals.length)
line(`  ...on how many different websites`, sites.length)
console.log("\n  websites, by how the search went:")
for (const [k, n] of Object.entries(byOutcome).sort((a, b) => b[1] - a[1])) line(`    ${k}`, n, sites.length)
line("  websites where at least one map document was found", sitesWithCand.size, okSites.length)
console.log("\n  map documents found:")
line("    total", cands.length)
for (const [k, n] of Object.entries(count(cands, (c) => `${c.format ?? "pdf"} / ${c.confidence}`)).sort((a, b) => b[1] - a[1])) line(`    ${k}`, n, cands.length)
line("    on a shared website, not tied to one hospital (left out)", unattributed.length, cands.length)
line("    found in a real browser", cands.filter((c) => c.foundBy === "browser").length, cands.length)
line("    from the Internet Archive's saved copies", cands.filter((c) => c.foundBy === "archive").length, cands.length)
line("  hospitals with at least one map document", hospWithCand.size, hospitals.length)
console.log("\n  building maps:")
line("    approved to download", sources.length)
line("    downloaded", downloaded.length, sources.length)
for (const [k, n] of Object.entries(count(rejected, (r) => r.reason)).sort((a, b) => b[1] - a[1])) line(`    rejected: ${k}`, n, sources.length)
line(`  maps built (public/world/venues/osm-${cc}-*)`, venues.length, hospitals.length)
console.log("")
