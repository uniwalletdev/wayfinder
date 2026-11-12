// How many real hospital PDF maps did the run get? Run from the wayfinder folder:
//   node scripts/world/summary.mjs
// Counts documents (not hospitals): a health system's one map PDF is found on the
// website of every hospital it runs, so a per-hospital tally repeats it dozens of times.
import { existsSync, readFileSync, readdirSync } from "fs"

const read = (p, d) => { try { return JSON.parse(readFileSync(p, "utf8")) } catch { return d } }
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, "") } catch { return "?" } }

const found = existsSync("data/world") ? readdirSync("data/world").map((f) => /^plan-candidates-([a-z]{2})\.json$/.exec(f)?.[1]).filter(Boolean) : []
for (const cc of found.length ? found.sort() : ["us", "ca"]) {
  const cand = read(`data/world/plan-candidates-${cc}.json`, null)
  if (!cand) { console.log(`${cc.toUpperCase()}: no results file yet (data/world/plan-candidates-${cc}.json)`); continue }
  const all = cand.candidates ?? []
  const good = all.filter((c) => c.confidence === "high" && ["floor-plan", "site-map"].includes(c.kind) && (c.format ?? "pdf") === "pdf")
  const floor = good.filter((c) => c.kind === "floor-plan")
  const sources = read(`data/world/plan-sources-${cc}.json`, { sources: [] }).sources ?? []
  console.log(`\n=== ${cc.toUpperCase()} ===`)
  console.log(`hospitals crawled:                      ${Object.keys(cand.crawled ?? {}).length}`)
  console.log(`unique map documents found:             ${all.length}`)
  console.log(`  high-confidence PDF floor plans / site maps: ${good.length}  (floor plans: ${floor.length})`)
  console.log(`  ...on ${new Set(good.map((c) => host(c.url))).size} different websites, covering ${new Set(good.map((c) => c.hospitalCode)).size} hospitals`)
  console.log(`approved for download:                  ${sources.length}`)
}
const sheets = read("data/world/mapped-sites.json", { sheets: [] }).sheets ?? []
const venues = existsSync("public/world/venues") ? readdirSync("public/world/venues").filter((f) => f.endsWith(".json")).length : 0
console.log(`\nmaps drawn from PDFs (data/world/mapped-sites.json): ${sheets.length}`)
console.log(`finished map files (public/world/venues):            ${venues}`)
