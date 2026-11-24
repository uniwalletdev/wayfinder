// Checks scripts/maps/lib/maps-manifest.mjs: the list of Findway's own maps
// with a fingerprint of each, which the apps compare with the website's to
// find the maps improved since they were built. Then checks it against the
// real catalog.
//
// Run: node scripts/maps/test/maps-manifest.test.mjs
import { existsSync, readFileSync } from "node:fs"
import { buildManifest, fingerprint, parseCatalogData, planPaths } from "../lib/maps-manifest.mjs"
import { group, check, throws, report } from "../../nhs/test/harness.mjs"

const CATALOG = `
export const MAPPED_VENUE_SUMMARIES: VenueSummary[] = [
  {"id":"a","slug":"a","name":"Alpha Hospital","center":{"lat":51.5,"lng":-0.1},"preview":"/venue-previews/a.webp"},
  {"id":"b","slug":"b","name":"Beta Hospital","center":{"lat":52.5,"lng":-1.1}},
]

export const VENUE_LOADERS: Record<string, () => Promise<Venue>> = {
  "a": () => import("./alpha").then((m) => m.ALPHA_VENUE),
  "b": () => import("./beta").then((m) => m.BETA_VENUE),
}
`
const modules = {
  alpha: `export const ALPHA_VENUE = { floorPlans: [{ imageUrl: "/floorplans/a/ground.svg" }, { imageUrl: "/floorplans/a/first.svg" }, { imageUrl: "/floorplans/a/ground.svg" }] }`,
  beta: `export const BETA_VENUE = { floorPlans: [] }`,
}
const files = { "/floorplans/a/ground.svg": "<svg>ground</svg>", "/floorplans/a/first.svg": "<svg>first</svg>" }
const build = (mods = modules, fs = files) =>
  buildManifest(CATALOG, (name) => mods[name], (path) => (path in fs ? Buffer.from(fs[path]) : null))
const revOf = (m, id) => m.venues.find((v) => v.id === id).rev

group("reading the generated catalog")
{
  const { summaries, modules: mods } = parseCatalogData(CATALOG)
  check("one summary per line, as JSON", summaries.length === 2 && summaries[0].name === "Alpha Hospital" && summaries[1].center.lat === 52.5)
  check("the module behind each id", mods.get("a") === "alpha" && mods.get("b") === "beta")
  check("the plans a module names, each once, sorted", JSON.stringify(planPaths(modules.alpha)) === JSON.stringify(["/floorplans/a/first.svg", "/floorplans/a/ground.svg"]))
  check("a plan path ends at a query string", JSON.stringify(planPaths(`"/floorplans/x/a.svg?v=2"`)) === JSON.stringify(["/floorplans/x/a.svg"]))
}

group("fingerprints")
{
  const m = build()
  check("every map is listed, its summary kept, with a fingerprint", m.version === 1 && m.venues.length === 2 && m.venues[0].preview === "/venue-previews/a.webp" && /^[0-9a-f]{16}$/.test(m.venues[0].rev))
  check("the same sources give the same fingerprints", JSON.stringify(build()) === JSON.stringify(m))
  check("different maps have different fingerprints", revOf(m, "a") !== revOf(m, "b"))
  const moved = build({ ...modules, alpha: modules.alpha.replace("first.svg", "first-2.svg") }, { ...files, "/floorplans/a/first-2.svg": files["/floorplans/a/first.svg"] })
  check("a changed venue module changes its map's fingerprint only", revOf(moved, "a") !== revOf(m, "a") && revOf(moved, "b") === revOf(m, "b"))
  const redrawn = build(modules, { ...files, "/floorplans/a/ground.svg": "<svg>ground, redrawn</svg>" })
  check("a redrawn plan image changes its map's fingerprint", revOf(redrawn, "a") !== revOf(m, "a") && revOf(redrawn, "b") === revOf(m, "b"))
  const missing = build(modules, { "/floorplans/a/first.svg": files["/floorplans/a/first.svg"] })
  check("a plan image not there yet still counts, and adding it changes the fingerprint", revOf(missing, "a") !== revOf(m, "a"))
  check("parts are kept apart: moving bytes between them changes the hash", fingerprint(["ab", "c"]) !== fingerprint(["a", "bc"]))
  throws("a summary with no module to load it from is an error", () =>
    buildManifest(CATALOG.replace(`  "b": () => import("./beta").then((m) => m.BETA_VENUE),\n`, ""), (name) => modules[name], () => null), /no module/)
}

group("the real catalog")
{
  const VENUES = new URL("../../../src/lib/venues/", import.meta.url)
  const PUBLIC = new URL("../../../public/", import.meta.url)
  const source = readFileSync(new URL("catalog-data.ts", VENUES), "utf8")
  const real = buildManifest(
    source,
    (name) => readFileSync(new URL(`${name}.ts`, VENUES), "utf8"),
    (path) => (existsSync(new URL(`.${path}`, PUBLIC)) ? readFileSync(new URL(`.${path}`, PUBLIC)) : null),
  )
  const listed = (source.match(/^\s*\{"id":/gm) ?? []).length
  check("every mapped venue in the catalog is in the manifest", real.venues.length === listed && listed > 0, `${real.venues.length} of ${listed}`)
  check("fingerprints are all different", new Set(real.venues.map((v) => v.rev)).size === real.venues.length)
  const noPlans = real.venues.filter((v) => v.floors && !planPaths(readFileSync(new URL(`${parseCatalogData(source).modules.get(v.id)}.ts`, VENUES), "utf8")).length)
  check("a map with floors names its plan images, so redrawing one is noticed", noPlans.length === 0, noPlans.map((v) => v.id).join(", "))
}

report()
